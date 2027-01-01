"use client";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Copy, Check, Download, Printer, Share2, MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/catalog";
import {
  amountInWordsINR,
  calcOrderTotals,
  dateTime,
  statusMeta,
  type Quote,
} from "@/lib/quotes";
import {
  BUSINESS_PHONE_DISPLAY,
  BUSINESS_PHONE_TEL,
  buildPdfDownloadUrl,
  buildWhatsAppUrl,
  formatOrderWhatsAppMessage,
  shareOrDownloadBillPdf,
} from "@/lib/whatsapp";

const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";

function receiptTitle(status: string): string {
  if (status === "accepted" || status === "dispatched") return "ORDER RECEIPT";
  if (status === "declined" || status === "cancelled") {
    return `${status.toUpperCase()} ORDER SUMMARY`;
  }
  return "ESTIMATE / QUOTE";
}

export function ReceiptSheet({ quote }: { quote: Quote }) {
  const totals = calcOrderTotals(quote.quote_items);
  const statusLabel = statusMeta[quote.status]?.label ?? quote.status;

  return (
    <article className="mx-auto max-w-3xl bg-white p-6 text-slate-900 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            R.N. Chemicals
          </h2>
          <p className="text-xs font-medium text-slate-600">
            R.N. Enterprises • Housekeeping &amp; Chemical Supplies
          </p>
          <p className="text-xs text-slate-600">
            Jaipur, Rajasthan • Ph: +91 {BUSINESS_PHONE_DISPLAY}
            {contactEmail ? ` • ${contactEmail}` : ""}
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="inline-block rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold tracking-wider text-white">
            {receiptTitle(quote.status)}
          </p>
          <p className="mt-2 text-sm font-semibold tabular-nums">
            Order #{quote.id}
          </p>
          <p className="text-xs text-slate-600">
            Date: {dateTime(quote.created_at)}
          </p>
          <p className="text-xs font-medium text-slate-700">
            Status: {statusLabel}
          </p>
        </div>
      </div>

      <div className="grid gap-4 border-b border-slate-200 py-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Bill / Deliver To
          </p>
          <p className="mt-1 font-semibold text-slate-900">
            {quote.business_name || "Customer"}
          </p>
          <p className="text-slate-700">{quote.delivery_address}</p>
          <p className="text-slate-700 tabular-nums">Ph: {quote.phone}</p>
        </div>
        {quote.customer_note && (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Customer Note
            </p>
            <p className="mt-1 text-slate-700">{quote.customer_note}</p>
          </div>
        )}
      </div>

      <div className="overflow-x-auto py-4">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-left text-[11px] uppercase tracking-wide text-slate-600">
              <th className="py-2 pr-2">#</th>
              <th className="py-2 pr-3">Item</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">Rate</th>
              <th className="py-2 pr-2 text-right">Taxable</th>
              <th className="py-2 pr-2 text-right">GST</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {totals.lines.map((l, idx) => (
              <tr key={l.item.id}>
                <td className="py-2 pr-2 align-top text-slate-500 tabular-nums">
                  {idx + 1}
                </td>
                <td className="py-2 pr-3 align-top">
                  <p className="font-medium text-slate-900">{l.item.name_en}</p>
                  <p className="text-[11px] text-slate-500">
                    Unit: {l.item.uom} • GST {l.gstPercent}%
                  </p>
                </td>
                <td className="py-2 pr-2 text-right align-top tabular-nums">
                  {l.qty}
                </td>
                <td className="py-2 pr-2 text-right align-top tabular-nums">
                  {money(l.unitRate)}
                </td>
                <td className="py-2 pr-2 text-right align-top tabular-nums">
                  {money(l.taxable)}
                </td>
                <td className="py-2 pr-2 text-right align-top tabular-nums">
                  {money(l.gst)}
                </td>
                <td className="py-2 text-right align-top font-medium tabular-nums">
                  {money(l.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 border-t border-slate-300 pt-4 sm:grid-cols-[1.2fr_1fr]">
        <div className="space-y-2 text-xs text-slate-600">
          <div>
            <p className="font-semibold uppercase tracking-wide text-slate-500">
              Amount in Words
            </p>
            <p className="mt-0.5 text-sm font-medium text-slate-900">
              {amountInWordsINR(totals.grandTotal)}
            </p>
          </div>
          {totals.savings > 0.01 && (
            <p className="font-medium text-emerald-700">
              Negotiated discount vs list price: {money(totals.savings)}
            </p>
          )}
          <p className="pt-2 text-[11px] text-slate-500">
            This is a computer-generated{" "}
            {quote.status === "accepted" || quote.status === "dispatched"
              ? "order receipt"
              : "estimate"}{" "}
            from R.N. Chemicals. Intra-state GST split shown as CGST / SGST.
          </p>
        </div>

        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between text-slate-700">
            <dt>Taxable Subtotal</dt>
            <dd className="tabular-nums">{money(totals.subtotal)}</dd>
          </div>
          <div className="flex justify-between text-xs text-slate-600">
            <dt>CGST (50%)</dt>
            <dd className="tabular-nums">{money(totals.cgst)}</dd>
          </div>
          <div className="flex justify-between text-xs text-slate-600">
            <dt>SGST (50%)</dt>
            <dd className="tabular-nums">{money(totals.sgst)}</dd>
          </div>
          <div className="flex justify-between text-slate-700">
            <dt>Total GST</dt>
            <dd className="tabular-nums">{money(totals.gstTotal)}</dd>
          </div>
          <div className="flex justify-between border-t-2 border-slate-900 pt-2 text-base font-bold text-slate-900">
            <dt>Grand Total</dt>
            <dd className="tabular-nums">{money(totals.grandTotal)}</dd>
          </div>
        </dl>
      </div>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-4 border-t border-dashed border-slate-300 pt-4 text-xs text-slate-500">
        <p>Thank you for your business!</p>
        <div className="text-right">
          <p className="h-8" />
          <p className="border-t border-slate-400 px-4 pt-1 font-medium text-slate-700">
            For R.N. Chemicals
          </p>
        </div>
      </div>
    </article>
  );
}

export function ReceiptModal({
  quote,
  onClose,
  recipient = "customer",
}: {
  quote: Quote | null;
  onClose: () => void;
  recipient?: "customer" | "owner";
}) {
  const [copied, setCopied] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStatus, setPdfStatus] = useState("");
  if (!quote) return null;

  const waMessage = formatOrderWhatsAppMessage(quote, contactEmail || undefined);
  const waTargetPhone = recipient === "owner" ? BUSINESS_PHONE_TEL : quote.phone;
  const waForwardUrl = buildWhatsAppUrl(null, waMessage);

  async function sendPdfOnWhatsApp() {
    if (!quote) return;
    setPdfBusy(true);
    setPdfStatus("");
    const result = await shareOrDownloadBillPdf(quote, waTargetPhone, {
      openWhatsAppFallback: true,
    });
    setPdfBusy(false);
    if (result.mode === "shared") setPdfStatus("PDF shared to WhatsApp.");
    else if (result.mode === "downloaded") {
      setPdfStatus(
        result.popupBlocked
          ? "PDF downloaded — attach it in WhatsApp."
          : "PDF downloaded & WhatsApp opened — attach the PDF and tap Send.",
      );
    } else if (result.mode === "error") {
      setPdfStatus(result.message);
    }
  }

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(waMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Dialog.Root open={Boolean(quote)} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="print-hide fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          className="print-hide fixed inset-3 z-50 mx-auto flex max-w-4xl flex-col overflow-hidden rounded-3xl border bg-background shadow-2xl md:inset-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-6">
            <Dialog.Title className="text-lg font-semibold tracking-tight">
              Receipt — Order #{quote.id}
            </Dialog.Title>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                className="rounded-full"
                onClick={() => window.print()}
              >
                <Printer />
                Print / Save PDF
              </Button>
              <Button
                asChild
                size="sm"
                variant="secondary"
                className="rounded-full"
              >
                <a href={buildPdfDownloadUrl(quote.id)}>
                  <Download />
                  Download PDF
                </a>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={pdfBusy}
                className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                onClick={sendPdfOnWhatsApp}
              >
                <MessageCircle />
                {pdfBusy
                  ? "Preparing..."
                  : recipient === "owner"
                    ? "Send PDF to Owner"
                    : "Send PDF to Customer"}
              </Button>
              <Button asChild size="sm" variant="outline" className="rounded-full">
                <a href={waForwardUrl} target="_blank" rel="noopener noreferrer">
                  <Share2 />
                  Forward
                </a>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={copyMessage}
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "Copied" : "Copy"}
              </Button>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Close receipt">
                  <X />
                </Button>
              </Dialog.Close>
            </div>
          </div>

          {pdfStatus && (
            <p role="status" className="border-b bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-800 sm:px-6 dark:text-emerald-200">
              {pdfStatus}
            </p>
          )}

          <div className="flex-1 overflow-y-auto bg-slate-100 p-3 sm:p-6">
            <div className="overflow-hidden rounded-2xl shadow-sm">
              <ReceiptSheet quote={quote} />
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
