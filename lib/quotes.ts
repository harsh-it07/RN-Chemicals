export type QuoteItem = {
  id: number;
  product_id?: number | null;
  name_en: string;
  uom: string;
  base_rate: number;
  gst_percent: number;
  quantity: number;
  requested_rate: number | null;
  final_negotiated_rate: number | null;
};

export type Quote = {
  id: number;
  status: string;
  total_amount: number;
  business_name: string | null;
  delivery_address: string;
  phone: string;
  customer_note: string | null;
  created_at: string;
  updated_at?: string;
  quote_items: QuoteItem[];
};

export const statuses = [
  "pending",
  "negotiating",
  "finalized",
  "accepted",
  "declined",
  "dispatched",
  "cancelled",
] as const;

export type QuoteStatus = (typeof statuses)[number];

export type OrderGroup =
  | "all"
  | "current"
  | "finalized"
  | "accepted"
  | "done"
  | "closed";

export const orderGroups: {
  id: OrderGroup;
  label: string;
  statuses: readonly string[] | null;
}[] = [
  { id: "all", label: "All orders", statuses: null },
  { id: "current", label: "Current / Pending", statuses: ["pending", "negotiating"] },
  { id: "finalized", label: "Finalized", statuses: ["finalized"] },
  { id: "accepted", label: "Accepted", statuses: ["accepted"] },
  { id: "done", label: "Done / Dispatched", statuses: ["dispatched"] },
  { id: "closed", label: "Declined / Cancelled", statuses: ["declined", "cancelled"] },
];

export const statusMeta: Record<
  string,
  { label: string; badge: string }
> = {
  pending: {
    label: "Pending",
    badge: "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  negotiating: {
    label: "Negotiating",
    badge: "bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300",
  },
  finalized: {
    label: "Finalized",
    badge: "bg-violet-500/15 text-violet-700 border-violet-500/30 dark:text-violet-300",
  },
  accepted: {
    label: "Accepted",
    badge: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  },
  dispatched: {
    label: "Dispatched (Done)",
    badge: "bg-teal-500/15 text-teal-700 border-teal-500/30 dark:text-teal-300",
  },
  declined: {
    label: "Declined",
    badge: "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300",
  },
  cancelled: {
    label: "Cancelled",
    badge: "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  },
};

export const isFinal = (s: string) =>
  ["finalized", "accepted", "dispatched"].includes(s);
export const isLocked = (s: string) => ["accepted", "dispatched"].includes(s);

export const listTotal = (q: Quote) =>
  q.quote_items.reduce(
    (s, i) =>
      s +
      Number(i.quantity) *
        Number(i.base_rate) *
        (1 + Number(i.gst_percent) / 100),
    0,
  );

export const date = (s: string) =>
  new Date(s).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const dateTime = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function calcOrderTotals(
  items: QuoteItem[],
  rateOverrides?: Record<number, number | null>,
) {
  const lines = items.map((i) => {
    const baseRate = Number(i.base_rate);
    const qty = Number(i.quantity);
    const gstPercent = Number(i.gst_percent);
    const negotiated =
      rateOverrides && i.id in rateOverrides
        ? rateOverrides[i.id]
        : i.final_negotiated_rate !== null
          ? Number(i.final_negotiated_rate)
          : null;
    const unitRate =
      negotiated !== null && negotiated > 0 ? negotiated : baseRate;
    const taxable = qty * unitRate;
    const gst = (taxable * gstPercent) / 100;
    const lineTotal = taxable + gst;
    const listLineTotal = qty * baseRate * (1 + gstPercent / 100);
    return { item: i, unitRate, qty, gstPercent, taxable, gst, lineTotal, listLineTotal };
  });

  const subtotal = lines.reduce((s, l) => s + l.taxable, 0);
  const gstTotal = lines.reduce((s, l) => s + l.gst, 0);
  const grandTotal = subtotal + gstTotal;
  const listGrandTotal = lines.reduce((s, l) => s + l.listLineTotal, 0);
  return {
    lines,
    subtotal,
    gstTotal,
    cgst: gstTotal / 2,
    sgst: gstTotal / 2,
    grandTotal,
    listGrandTotal,
    savings: Math.max(0, listGrandTotal - grandTotal),
  };
}

const ones = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const tens = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function twoDigits(n: number): string {
  if (n < 20) return ones[n];
  return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`;
}

function intToIndianWords(num: number): string {
  if (num === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(num / 10000000);
  num %= 10000000;
  const lakh = Math.floor(num / 100000);
  num %= 100000;
  const thousand = Math.floor(num / 1000);
  num %= 1000;
  const hundred = Math.floor(num / 100);
  num %= 100;

  if (crore) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ones[hundred]} Hundred`);
  if (num) parts.push(twoDigits(num));
  return parts.join(" ");
}

export function amountInWordsINR(amount: number): string {
  const safe = Math.max(0, Math.round(amount * 100) / 100);
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const rupeePart = `${intToIndianWords(rupees)} ${rupees === 1 ? "Rupee" : "Rupees"}`;
  if (!paise) return `${rupeePart} Only`;
  return `${rupeePart} and ${twoDigits(paise)} Paise Only`;
}

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function downloadCsv(filename: string, rows: unknown[][]): void {
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const objectUrl = URL.createObjectURL(blob);
  link.href = objectUrl;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(objectUrl);
}
