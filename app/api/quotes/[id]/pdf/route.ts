import { NextResponse, type NextRequest } from "next/server";
import { generateBillPdfBytes } from "@/lib/pdf-bill";
import { SlidingWindowLimiter } from "@/lib/rate-limit";
import type { Quote } from "@/lib/quotes";
import { createClient } from "@/lib/supabase/server";
import { key, url } from "@/lib/supabase/env";

export const runtime = "nodejs";

const pdfLimiter = new SlidingWindowLimiter(20, 60_000);
const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!url || !key) {
    return NextResponse.json(
      { error: "Service unavailable." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  if (!/^[1-9]\d*$/.test(id) || id.length > 18) {
    return NextResponse.json(
      { error: "Invalid order ID." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // Authenticate caller server-side; Postgres RLS enforces ownership or admin role.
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

  const rate = pdfLimiter.check(user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many PDF requests. Please wait a moment." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSec) },
      },
    );
  }

  const quoteId = Number(id);
  const { data: quote, error: queryError } = await db
    .from("quotes")
    .select("*, quote_items(*)")
    .eq("id", quoteId)
    .maybeSingle();

  if (queryError) {
    return NextResponse.json(
      { error: "Could not load order." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (!quote) {
    return NextResponse.json(
      { error: "Order not found." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  // Generate PDF bills on the fly in memory (0 bytes stored on Supabase or public CDNs).
  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined;
  let pdfBytes: Uint8Array;
  try {
    pdfBytes = await generateBillPdfBytes(quote as Quote, contactEmail);
  } catch {
    return NextResponse.json(
      { error: "Could not generate PDF bill." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  const download = request.nextUrl.searchParams.get("download") === "1";
  const safeFilename = `RN-Chemicals-Bill-${quoteId}.pdf`;
  const body = Buffer.from(pdfBytes);

  return new NextResponse(body, {
    status: 200,
    headers: {
      ...NO_STORE_HEADERS,
      "Content-Type": "application/pdf",
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeFilename}"`,
    },
  });
}
