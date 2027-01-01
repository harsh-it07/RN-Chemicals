import { NextResponse, type NextRequest } from "next/server";
import { MAX_IMAGE_BYTES, validateUploadedImage } from "@/lib/file-upload";
import { ConcurrencyGuard, SlidingWindowLimiter, withTimeout } from "@/lib/rate-limit";
import { isR2ImagesConfigured, uploadR2ProductImage } from "@/lib/r2";
import { buildProductImageObjectKey } from "@/lib/r2-keys";
import { createClient } from "@/lib/supabase/server";
import { key, url } from "@/lib/supabase/env";

const MAX_MULTIPART_BYTES = MAX_IMAGE_BYTES + 64 * 1024;
const UPLOAD_TIMEOUT_MS = 15_000;
const uploadLimiter = new SlidingWindowLimiter(10, 60_000);
const uploadConcurrency = new ConcurrencyGuard(4);

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function getExpectedOrigin(request: NextRequest): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {
      // Fall back to request origin if misconfigured.
    }
  }
  return request.nextUrl.origin;
}

export async function POST(request: NextRequest) {
  if (!url || !key) {
    return NextResponse.json(
      { error: "Storage service is unavailable." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  // Defense-in-depth CSRF protection: reject cross-site browser requests explicitly.
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return NextResponse.json(
      { error: "Cross-site upload requests are not allowed." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }
  const originHeader = request.headers.get("origin");
  if (originHeader) {
    let requestOrigin: string | null = null;
    try {
      requestOrigin = new URL(originHeader).origin;
    } catch {
      requestOrigin = null;
    }
    if (!requestOrigin || requestOrigin !== getExpectedOrigin(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }
  }

  // Independent server-side authentication, role, and optional TOTP MFA check.
  const db = await createClient();
  const {
    data: { user },
    error: userError,
  } = await db.auth.getUser();
  if (userError || !user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || profile?.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { data: aal, error: aalError } =
    await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2")) {
    return NextResponse.json(
      { error: "Two-factor verification required." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  // Per-admin rate limit (unforgeable key: verified user.id).
  const rate = uploadLimiter.check(user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many uploads. Please wait before trying again." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSec) },
      },
    );
  }

  // Fail closed if Cloudflare R2 is not configured (never fall back to Supabase Storage).
  if (!isR2ImagesConfigured()) {
    return NextResponse.json(
      { error: "Cloudflare R2 image storage is not configured yet." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  // Reject oversized request bodies before buffering multipart data in memory.
  const rawContentLength = request.headers.get("content-length");
  if (rawContentLength !== null) {
    const contentLength = Number(rawContentLength);
    if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > MAX_MULTIPART_BYTES) {
      return NextResponse.json(
        { error: "Upload request exceeds maximum allowed size (2 MB)." },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (!uploadConcurrency.tryAcquire()) {
    return NextResponse.json(
      { error: "Upload service is busy. Please retry shortly." },
      { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "5" } },
    );
  }

  try {
    let formData: FormData;
    try {
      formData = await withTimeout(request.formData(), UPLOAD_TIMEOUT_MS, "Form parsing");
    } catch {
      return NextResponse.json(
        { error: "Could not read uploaded form data." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No image file provided." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: "Image must be between 1 byte and 2 MB." },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validation = validateUploadedImage(file.type, bytes);
    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    // Server-generated CSPRNG UUID key ignores any user-supplied filename.
    const safeKey = buildProductImageObjectKey(validation.ext);
    let publicUrl: string;
    try {
      publicUrl = await uploadR2ProductImage(
        safeKey,
        bytes,
        validation.mime,
        UPLOAD_TIMEOUT_MS,
      );
    } catch {
      return NextResponse.json(
        { error: "Could not store image in Cloudflare R2. Please try again." },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      { url: publicUrl },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } finally {
    uploadConcurrency.release();
  }
}
