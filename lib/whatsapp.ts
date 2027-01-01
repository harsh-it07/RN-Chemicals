import { money } from "./catalog";
import {
  amountInWordsINR,
  calcOrderTotals,
  dateTime,
  statusMeta,
  type Quote,
} from "./quotes";

export const BUSINESS_PHONE_DISPLAY = "94146 95652";
export const BUSINESS_PHONE_TEL = "+919414695652";

export function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

const footerByStatus: Record<string, string> = {
  pending: "New order bill / quote request — please confirm availability and final rates.",
  negotiating: "Here is the updated bill & rate summary. Please reply to confirm.",
  finalized: "Your quote is finalized! Please accept it in My quotes or reply here to confirm.",
  accepted: "Thank you for confirming! We are preparing your order for dispatch.",
  dispatched: "Your order has been dispatched. Thank you for your business!",
  declined: "This quote was declined. Reach out anytime for revised rates.",
  cancelled: "This order has been cancelled. Reach out anytime if you need anything else.",
};

export function formatOrderWhatsAppMessage(
  q: Quote,
  contactEmail?: string,
): string {
  const totals = calcOrderTotals(q.quote_items);
  const statusLabel = statusMeta[q.status]?.label ?? q.status;
  const heading = ["accepted", "dispatched"].includes(q.status)
    ? "ORDER BILL & RECEIPT"
    : "ORDER BILL / QUOTE";
  const compact = totals.lines.length > 20;

  const itemLines = totals.lines.flatMap((l, idx) => {
    const asked =
      l.item.requested_rate !== null &&
      Math.abs(Number(l.item.requested_rate) - l.unitRate) > 0.001
        ? ` (Asked: ${money(Number(l.item.requested_rate))})`
        : "";
    if (compact) {
      return [
        `${idx + 1}. ${l.item.name_en} — ${l.qty} ${l.item.uom} × ${money(l.unitRate)} (+${l.gstPercent}% GST) = ${money(l.lineTotal)}${asked}`,
      ];
    }
    return [
      `${idx + 1}. ${l.item.name_en} — ${l.qty} ${l.item.uom} × ${money(l.unitRate)}${asked}`,
      `   Taxable: ${money(l.taxable)} + GST ${l.gstPercent}% (${money(l.gst)}) = *${money(l.lineTotal)}*`,
    ];
  });

  const lines: string[] = [
    `*R.N. Chemicals — ${heading} #${q.id}*`,
    `Status: *${statusLabel}*`,
    `Date: ${dateTime(q.created_at)}`,
    q.business_name ? `Customer: ${q.business_name}` : "",
    `Phone: ${q.phone}`,
    `Delivery: ${q.delivery_address}`,
    "",
    "*Bill Items:*",
    ...itemLines,
    "",
    `Taxable Subtotal: ${money(totals.subtotal)}`,
    `CGST (50%): ${money(totals.cgst)}`,
    `SGST (50%): ${money(totals.sgst)}`,
    `Total GST: ${money(totals.gstTotal)}`,
    `*Grand Total (incl. GST): ${money(totals.grandTotal)}*`,
    `In Words: ${amountInWordsINR(totals.grandTotal)}`,
  ];

  if (totals.savings > 0.01) {
    lines.push(`Discount vs list rate: −${money(totals.savings)}`);
  }
  if (q.customer_note) {
    lines.push("", `Note: ${q.customer_note}`);
  }

  lines.push(
    "",
    footerByStatus[q.status] ?? "Please contact us for any questions.",
    `R.N. Chemicals, Jaipur | +91 ${BUSINESS_PHONE_DISPLAY}${contactEmail ? ` | ${contactEmail}` : ""}`,
  );

  return lines.filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== "")).join("\n");
}

export function buildWhatsAppUrl(phone: string | null, message: string): string {
  const encoded = encodeURIComponent(message);
  if (!phone) return `https://wa.me/?text=${encoded}`;
  const normalized = normalizeWhatsAppPhone(phone);
  return `https://wa.me/${normalized}?text=${encoded}`;
}

export function buildInquiryWhatsAppUrl(phone: string, name: string): string {
  const msg = `Namaste ${name}, thank you for contacting R.N. Chemicals, Jaipur. How can we help you today?`;
  return buildWhatsAppUrl(phone, msg);
}

export function buildPdfDownloadUrl(quoteId: number): string {
  return `/api/quotes/${quoteId}/pdf?download=1`;
}

export function buildPdfFilename(quoteId: number): string {
  return `RN-Chemicals-Bill-${quoteId}.pdf`;
}

/**
 * Short 2-line caption paired with the attached/downloaded PDF bill (replaces long text bills).
 */
export function formatShortPdfWhatsAppMessage(q: Quote): string {
  const totals = calcOrderTotals(q.quote_items);
  const label = ["accepted", "dispatched"].includes(q.status) ? "Receipt" : "Bill / Quote";
  const customer = q.business_name ? ` (${q.business_name})` : "";
  return `Namaste R.N. Chemicals, please find ${label} #${q.id}${customer} PDF attached.\nItems: ${q.quote_items.length} | Grand Total (incl. GST): ${money(totals.grandTotal)}`;
}

export type PdfShareResult =
  | { mode: "shared" }
  | { mode: "cancelled" }
  | { mode: "downloaded"; popupBlocked: boolean }
  | { mode: "error"; message: string };

/**
 * Fetches the authoritative server-generated PDF bill:
 * - On mobile browsers supporting Web Share files, opens the native share sheet with the actual PDF attached.
 * - On desktop browsers (where wa.me cannot attach files), auto-downloads the PDF and opens WhatsApp chat
 *   with a short caption so the user only drops/attaches the PDF file instead of pasting text.
 */
export async function shareOrDownloadBillPdf(
  q: Quote,
  targetPhone: string | null = BUSINESS_PHONE_TEL,
  options?: { openWhatsAppFallback?: boolean },
): Promise<PdfShareResult> {
  const filename = buildPdfFilename(q.id);
  const caption = formatShortPdfWhatsAppMessage(q);
  const shouldOpenWa = options?.openWhatsAppFallback ?? true;

  let blob: Blob;
  try {
    const res = await fetch(buildPdfDownloadUrl(q.id), {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) {
      return { mode: "error", message: "Could not generate the PDF bill. Please try again." };
    }
    blob = await res.blob();
  } catch {
    return { mode: "error", message: "Network error while generating the PDF bill." };
  }

  const pdfFile = new File([blob], filename, { type: "application/pdf" });

  // Mobile / Web Share API with file attachment support
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        files: [pdfFile],
        title: `R.N. Chemicals Bill #${q.id}`,
        text: caption,
      });
      return { mode: "shared" };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { mode: "cancelled" };
      }
      // Fall through to download + WhatsApp chat fallback
    }
  }

  // Desktop fallback: download the PDF file cleanly + open WhatsApp with short PDF caption
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

  let popupBlocked = false;
  if (shouldOpenWa) {
    const waUrl = buildWhatsAppUrl(targetPhone, caption);
    const popup = window.open(waUrl, "_blank", "noopener,noreferrer");
    popupBlocked = !popup;
  }
  return { mode: "downloaded", popupBlocked };
}
