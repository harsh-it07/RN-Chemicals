"use client";
import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  MessageCircle,
  PackageMinus,
  PackagePlus,
  Phone,
  Share2,
  Trash2,
  Truck,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { money } from "@/lib/catalog";
import { safeTelHref } from "@/lib/safe-url";
import {
  allowedTransitions,
  calcOrderTotals,
  dateTime,
  isLocked,
  statusMeta,
  type Quote,
} from "@/lib/quotes";
import {
  buildWhatsAppUrl,
  formatOrderWhatsAppMessage,
} from "@/lib/whatsapp";

const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined;

export type AdminQuote = Quote & {
  quote_notes: { id: number; body: string; created_at?: string }[];
};

export function OrderCard({
  q,
  stockByProductId,
  reload,
  onOpenReceipt,
}: {
  q: AdminQuote;
  stockByProductId: Map<number, number | null>;
  reload: () => Promise<void>;
  onOpenReceipt: (quote: AdminQuote) => void;
}) {
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [rateDrafts, setRateDrafts] = useState<Record<number, string>>({});

  const locked = isLocked(q.status);
  const meta = statusMeta[q.status] ?? {
    label: q.status,
    badge: "border-slate-500/30 bg-slate-500/10 text-muted-foreground",
  };

  const rateOverrides = useMemo(() => {
    const map: Record<number, number | null> = {};
    for (const [idStr, raw] of Object.entries(rateDrafts)) {
      const n = raw.trim() === "" ? null : Number(raw);
      map[Number(idStr)] = n !== null && !Number.isNaN(n) && n > 0 ? n : null;
    }
    return map;
  }, [rateDrafts]);

  const hasUnsavedRates = Object.keys(rateDrafts).length > 0;
  const totals = useMemo(
    () => calcOrderTotals(q.quote_items, rateOverrides),
    [q.quote_items, rateOverrides],
  );
  const savedTotals = useMemo(
    () => calcOrderTotals(q.quote_items),
    [q.quote_items],
  );

  const waMessage = useMemo(
    () => formatOrderWhatsAppMessage(q, contactEmail),
    [q],
  );
  const waCustomerUrl = buildWhatsAppUrl(q.phone, waMessage);
  const waForwardUrl = buildWhatsAppUrl(null, waMessage);

  const trackedOrderItems = useMemo(
    () =>
      q.quote_items.filter(
        (item) =>
          item.product_id != null &&
          stockByProductId.has(item.product_id) &&
          stockByProductId.get(item.product_id) !== null,
      ),
    [q.quote_items, stockByProductId],
  );

  async function setStatus(status: string) {
    setBusy(true);
    const { error } = await createClient()
      .from("quotes")
      .update({ status })
      .eq("id", q.id);
    setBusy(false);
    setMsg(
      error?.message ??
        `Status updated to ${statusMeta[status]?.label ?? status}.`,
    );
    if (!error) await reload();
  }

  async function saveRates(nextStatus: string) {
    setBusy(true);
    setMsg("");
    const db = createClient();
    for (const i of q.quote_items) {
      if (!(i.id in rateDrafts)) continue;
      const raw = rateDrafts[i.id].trim();
      const rate = raw === "" ? null : Number(raw);
      if (rate !== null && (Number.isNaN(rate) || rate <= 0)) {
        setBusy(false);
        return setMsg(`Enter a valid positive rate for ${i.name_en}.`);
      }
      if (rate === i.final_negotiated_rate) continue;
      const { error } = await db
        .from("quote_items")
        .update({ final_negotiated_rate: rate })
        .eq("id", i.id)
        .eq("quote_id", q.id);
      if (error) {
        setBusy(false);
        return setMsg(error.message);
      }
    }
    const { error } = await db
      .from("quotes")
      .update({ status: nextStatus })
      .eq("id", q.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    setRateDrafts({});
    setMsg(
      nextStatus === "finalized"
        ? "Rates saved and quote finalized. Ready to send on WhatsApp!"
        : "Rates saved.",
    );
    await reload();
  }

  async function deductStock() {
    if (!trackedOrderItems.length || q.stock_deducted_at) return;
    const summary = trackedOrderItems
      .map((item) => {
        const current = stockByProductId.get(item.product_id!) ?? 0;
        const next = current - item.quantity;
        return `• ${item.name_en}: ${current} → ${next} (-${item.quantity})`;
      })
      .join("\n");
    if (
      !confirm(
        `Atomically deduct ordered quantities from inventory for Order #${q.id}?\n\n${summary}\n\nThis can only be run once per order.`,
      )
    ) {
      return;
    }

    setBusy(true);
    setMsg("");
    const { data, error } = await createClient().rpc("deduct_quote_stock", {
      p_quote_id: q.id,
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(`Inventory deducted atomically for ${data} tracked item(s).`);
    await reload();
  }

  async function restockStock() {
    if (!q.stock_deducted_at || q.stock_restocked_at) return;
    if (
      !confirm(
        `Restock deducted inventory quantities for cancelled Order #${q.id}?\n\nThis can only be run once per order.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setMsg("");
    const { data, error } = await createClient().rpc("restock_quote_stock", {
      p_quote_id: q.id,
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(`Inventory restocked atomically for ${data} tracked item(s).`);
    await reload();
  }

  async function copyWhatsApp() {
    try {
      await navigator.clipboard.writeText(waMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMsg("Could not copy automatically. Use the WhatsApp button directly.");
    }
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    const body = note.trim();
    if (!body) return;
    setBusy(true);
    const { error } = await createClient()
      .from("quote_notes")
      .insert({ quote_id: q.id, body });
    setBusy(false);
    if (error) return setMsg(error.message);
    setNote("");
    await reload();
  }

  async function deleteNote(noteId: number) {
    const { error } = await createClient()
      .from("quote_notes")
      .delete()
      .eq("id", noteId)
      .eq("quote_id", q.id);
    if (error) return setMsg(error.message);
    await reload();
  }

  const displayTotal = Number(q.total_amount) || savedTotals.grandTotal;
  const sortedNotes = [...q.quote_notes].sort((a, b) => a.id - b.id);

  return (
    <details className="glass group rounded-3xl p-4 sm:p-5">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold tracking-tight tabular-nums">
              #{q.id}
            </span>
            <span className="font-semibold">{q.business_name || q.phone}</span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badge}`}
            >
              {meta.label}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {dateTime(q.created_at)} • {q.quote_items.length}{" "}
            {q.quote_items.length === 1 ? "item" : "items"} • {q.phone}
          </p>
        </div>

        <div className="text-right">
          <p className="text-base font-semibold tabular-nums">
            {money(displayTotal)}
          </p>
          <p className="text-[11px] text-muted-foreground">
            incl. GST • Click to manage
          </p>
        </div>
      </summary>

      <div className="mt-4 space-y-4 border-t pt-4 text-sm">
        <div className="grid gap-3 rounded-2xl bg-muted/60 p-3.5 text-xs sm:grid-cols-2 sm:text-sm">
          <div className="space-y-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Delivery Details
            </p>
            <p className="font-medium">{q.business_name || "Customer"}</p>
            <p>{q.delivery_address}</p>
            <p className="tabular-nums">{q.phone}</p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Timeline &amp; Notes
            </p>
            <p>Created: {dateTime(q.created_at)}</p>
            {q.updated_at && q.updated_at !== q.created_at && (
              <p>Updated: {dateTime(q.updated_at)}</p>
            )}
            {q.customer_note && (
              <p className="pt-1 text-foreground">
                <strong>Customer note:</strong> {q.customer_note}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {safeTelHref(q.phone) && (
            <Button asChild size="sm" variant="secondary" className="rounded-full">
              <a href={safeTelHref(q.phone)!}>
                <Phone />
                Call
              </a>
            </Button>
          )}
          <Button
            asChild
            size="sm"
            className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
          >
            <a href={waCustomerUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle />
              WhatsApp Order
            </a>
          </Button>
          <Button asChild size="sm" variant="outline" className="rounded-full">
            <a href={waForwardUrl} target="_blank" rel="noopener noreferrer">
              <Share2 />
              Forward
            </a>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={copyWhatsApp}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy text"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="rounded-full"
            onClick={() => onOpenReceipt(q)}
          >
            <FileText />
            Receipt / Print
          </Button>
        </div>

        {hasUnsavedRates && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
            You have unsaved rate changes — save them before printing or sending
            on WhatsApp so totals match.
          </p>
        )}

        <div className="overflow-x-auto rounded-2xl border">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
            <thead className="bg-muted/70 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-2 py-2 text-right">Qty</th>
                <th className="px-2 py-2 text-right">List / Asked</th>
                <th className="px-2 py-2 text-right">Final rate (excl. GST)</th>
                <th className="px-3 py-2 text-right">Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {totals.lines.map((l) => {
                const draftVal =
                  l.item.id in rateDrafts
                    ? rateDrafts[l.item.id]
                    : l.item.final_negotiated_rate !== null
                      ? String(l.item.final_negotiated_rate)
                      : "";
                return (
                  <tr key={l.item.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{l.item.name_en}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {l.item.uom} • GST {l.gstPercent}%
                      </p>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      {l.qty}
                    </td>
                    <td className="px-2 py-2.5 text-right text-xs text-muted-foreground tabular-nums">
                      <div>{money(Number(l.item.base_rate))}</div>
                      {l.item.requested_rate !== null && (
                        <div className="text-foreground">
                          Asked {money(Number(l.item.requested_rate))}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <Input
                        type="number"
                        min="0.01"
                        step="0.01"
                        disabled={locked || busy}
                        aria-label={`Final rate for ${l.item.name_en}`}
                        placeholder={String(l.item.base_rate)}
                        value={draftVal}
                        onChange={(e) =>
                          setRateDrafts((d) => ({
                            ...d,
                            [l.item.id]: e.target.value,
                          }))
                        }
                        className="ml-auto h-8 w-24 text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                      {money(l.lineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {!locked && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  className="rounded-full"
                  onClick={() => saveRates("negotiating")}
                >
                  Save rates
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  className="rounded-full"
                  onClick={() => saveRates("finalized")}
                >
                  Finalize quote
                </Button>
              </>
            )}

            {q.status === "finalized" && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                className="rounded-full"
                onClick={() => setStatus("accepted")}
              >
                <CheckCircle2 />
                Mark accepted
              </Button>
            )}

            {q.status === "accepted" && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                className="rounded-full"
                onClick={() => setStatus("dispatched")}
              >
                <Truck />
                Mark dispatched (Done)
              </Button>
            )}

            {!["cancelled", "declined", "dispatched"].includes(q.status) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                className="rounded-full text-rose-600 hover:bg-rose-500/10"
                onClick={() => {
                  if (confirm(`Cancel order #${q.id}?`)) setStatus("cancelled");
                }}
              >
                <XCircle />
                Cancel
              </Button>
            )}

            {(q.status === "accepted" || q.status === "dispatched") &&
              trackedOrderItems.length > 0 &&
              !q.stock_deducted_at && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  className="rounded-full"
                  onClick={deductStock}
                >
                  <PackageMinus />
                  Deduct stock ({trackedOrderItems.length})
                </Button>
              )}

            {q.stock_deducted_at && !q.stock_restocked_at && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Stock deducted
              </span>
            )}

            {q.status === "cancelled" &&
              q.stock_deducted_at &&
              !q.stock_restocked_at && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  className="rounded-full"
                  onClick={restockStock}
                >
                  <PackagePlus />
                  Restock inventory
                </Button>
              )}

            {q.stock_restocked_at && (
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300">
                Stock restocked
              </span>
            )}

            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>Status:</span>
              <select
                value={q.status}
                disabled={busy || (allowedTransitions[q.status]?.length ?? 1) <= 1}
                onChange={(e) => setStatus(e.target.value)}
                className="glass h-8 rounded-full px-3 text-xs capitalize text-foreground"
              >
                {(allowedTransitions[q.status] ?? [q.status]).map((s) => (
                  <option key={s} value={s}>
                    {statusMeta[s]?.label ?? s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <dl className="min-w-[220px] space-y-1 text-right text-xs sm:text-sm">
            <div className="flex justify-between gap-6 text-muted-foreground">
              <dt>Taxable subtotal</dt>
              <dd className="tabular-nums">{money(totals.subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-6 text-muted-foreground">
              <dt>Total GST</dt>
              <dd className="tabular-nums">{money(totals.gstTotal)}</dd>
            </div>
            {totals.savings > 0.01 && (
              <div className="flex justify-between gap-6 text-emerald-700 dark:text-emerald-300">
                <dt>Discount vs list</dt>
                <dd className="tabular-nums">−{money(totals.savings)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-6 border-t pt-1 text-base font-semibold">
              <dt>Grand total</dt>
              <dd className="tabular-nums">{money(totals.grandTotal)}</dd>
            </div>
          </dl>
        </div>

        <div className="space-y-2 rounded-2xl bg-muted/40 p-3.5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Internal admin notes (private)
          </h4>
          {sortedNotes.length > 0 ? (
            <ul className="space-y-1.5 text-xs sm:text-sm">
              {sortedNotes.map((n) => (
                <li
                  key={n.id}
                  className="flex items-start justify-between gap-2 rounded-xl bg-background/60 px-3 py-2"
                >
                  <div>
                    <p>{n.body}</p>
                    {n.created_at && (
                      <p className="text-[11px] text-muted-foreground">
                        {dateTime(n.created_at)}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Delete note"
                    onClick={() => deleteNote(n.id)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No internal notes yet.</p>
          )}
          <form onSubmit={addNote} className="flex gap-2">
            <Input
              aria-label="Internal note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add dispatch note, payment note, follow-up..."
              required
              className="h-8 text-xs"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={busy}>
              Add note
            </Button>
          </form>
        </div>

        {msg && (
          <p role="status" className="text-xs font-medium text-foreground">
            {msg}
          </p>
        )}
      </div>
    </details>
  );
}
