import { NextResponse, type NextRequest } from "next/server";
import { generateBillPdfBytes } from "@/lib/pdf-bill";
import { getR2PrivatePdf, isR2PrivateConfigured, putR2PrivatePdf } from "@/lib/r2";
import { buildBillObjectKey } from "@/lib/r2-keys";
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

  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined;
  const typedQuote = quote as Quote;
  const download = request.nextUrl.searchParams.get("download") === "1";
  const safeFilename = `RN-Chemicals-Bill-${quoteId}.pdf`;
  const r2PrivateReady = isR2PrivateConfigured();
  const billObjectKey = buildBillObjectKey({
    id: typedQuote.id,
    status: typedQuote.status,
    total_amount: typedQuote.total_amount,
    business_name: typedQuote.business_name,
    delivery_address: typedQuote.delivery_address,
    phone: typedQuote.phone,
    customer_note: typedQuote.customer_note,
    contactEmail,
    items: typedQuote.quote_items ?? [],
  });

  let pdfBytes: Uint8Array | null = null;
  let storageHeader = "live";

  if (r2PrivateReady) {
    try {
      pdfBytes = await getR2PrivatePdf(billObjectKey);
      if (pdfBytes) storageHeader = "r2-hit";
    } catch (err) {
      console.error("[pdf] R2 read failed, regenerating:", err instanceof Error ? err.message : "unknown");
    }
  }

  if (!pdfBytes) {
    try {
      pdfBytes = await generateBillPdfBytes(typedQuote, contactEmail);
    } catch {
      return NextResponse.json(
        { error: "Could not generate PDF bill." },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }

    if (r2PrivateReady) {
      try {
        await putR2PrivatePdf(billObjectKey, pdfBytes, safeFilename);
        storageHeader = "r2-stored";
      } catch (err) {
        console.error("[pdf] R2 archive failed:", err instanceof Error ? err.message : "unknown");
      }
    }
  }

  const body = Buffer.from(pdfBytes);

  return new NextResponse(body, {
    status: 200,
    headers: {
      ...NO_STORE_HEADERS,
      "X-PDF-Storage": storageHeader,
      "Content-Type": "application/pdf",
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeFilename}"`,
    },
  });
}
