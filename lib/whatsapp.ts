import { money } from "./catalog";
import { calcOrderTotals, date, statusMeta, type Quote } from "./quotes";

export const BUSINESS_PHONE_DISPLAY = "94146 95652";
export const BUSINESS_PHONE_TEL = "+919414695652";

export function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

const footerByStatus: Record<string, string> = {
  pending: "We have received your request and will share your best rate shortly.",
  negotiating: "Here is our updated rate summary. Please reply to confirm.",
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
    ? "Order Receipt"
    : "Quote / Estimate";

  const lines: string[] = [
    `*R.N. Chemicals — ${heading} #${q.id}*`,
    `Status: *${statusLabel}*`,
    `Date: ${date(q.created_at)}`,
    q.business_name ? `Customer: ${q.business_name}` : "",
    `Phone: ${q.phone}`,
    `Delivery: ${q.delivery_address}`,
    "",
    "*Items:*",
    ...totals.lines.map(
      (l, idx) =>
        `${idx + 1}. ${l.item.name_en} — ${l.qty} ${l.item.uom} × ${money(l.unitRate)} (+${l.gstPercent}% GST) = ${money(l.lineTotal)}`,
    ),
    "",
    `Taxable Subtotal: ${money(totals.subtotal)}`,
    `Total GST: ${money(totals.gstTotal)}`,
    `*Grand Total (incl. GST): ${money(totals.grandTotal)}*`,
  ];

  if (totals.savings > 0.01) {
    lines.push(`Savings vs list rate: ${money(totals.savings)}`);
  }
  if (q.customer_note) {
    lines.push("", `Note: ${q.customer_note}`);
  }

  lines.push(
    "",
    footerByStatus[q.status] ?? "Please contact us for any questions.",
    `R.N. Chemicals, Jaipur | ${BUSINESS_PHONE_DISPLAY}${contactEmail ? ` | ${contactEmail}` : ""}`,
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
