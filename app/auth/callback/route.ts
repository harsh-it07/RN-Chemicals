import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getTrustedClientIp, SlidingWindowLimiter } from "@/lib/rate-limit";
import { safeNextPath } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { url, key } from "@/lib/supabase/env";

const callbackLimiter = new SlidingWindowLimiter(30, 60_000);

const emailOtpTypes = new Set<EmailOtpType>([
  "signup",
  "magiclink",
  "recovery",
  "invite",
  "email_change",
  "email",
]);

function isValidTokenParam(value: string | null): value is string {
  return (
    typeof value === "string" &&
    value.length >= 10 &&
    value.length <= 512 &&
    !/[\s\u0000-\u001f\u007f]/.test(value)
  );
}

function getOrigin(request: NextRequest): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {
      // Fall through to request origin if misconfigured.
    }
  }
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  // Only trust x-forwarded-host when it matches the request's own Host header.
  if (
    process.env.NODE_ENV !== "development" &&
    forwardedHost &&
    forwardedHost === request.nextUrl.host
  ) {
    return `https://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

export async function GET(request: NextRequest) {
  const clientKey = getTrustedClientIp(request.headers);
  const rate = callbackLimiter.check(clientKey);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many verification attempts. Please wait and try again." },
      {
        status: 429,
        headers: {
          "Cache-Control": "private, no-store",
          "Referrer-Policy": "no-referrer",
          "Retry-After": String(rate.retryAfterSec),
        },
      },
    );
  }

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const fallbackNext = type === "recovery" ? "/account?mode=reset" : "/account";
  const next = safeNextPath(params.get("next"), fallbackNext);
  const origin = getOrigin(request);

  // Reject ambiguous requests that carry both PKCE code and token_hash simultaneously.
  const hasCode = code !== null;
  const hasTokenHash = tokenHash !== null;
  let ok = false;

  if (url && key && hasCode !== hasTokenHash) {
    const supabase = await createClient();
    if (hasCode && isValidTokenParam(code)) {
      ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    } else if (
      hasTokenHash &&
      isValidTokenParam(tokenHash) &&
      type &&
      emailOtpTypes.has(type)
    ) {
      ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
    }
  }

  const target = ok ? new URL(next, origin) : new URL("/account?error=link", origin);
  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
