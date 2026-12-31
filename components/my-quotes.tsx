"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileText, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReceiptModal, ReceiptSheet } from "@/components/admin/receipt";
import { createClient } from "@/lib/supabase/client";
import { money } from "@/lib/catalog";
import { date, isFinal, listTotal, statusMeta, type Quote } from "@/lib/quotes";
import {
  BUSINESS_PHONE_TEL,
  buildWhatsAppUrl,
  formatOrderWhatsAppMessage,
} from "@/lib/whatsapp";

const steps = ["Pending", "Negotiating", "Finalized", "Dispatched"];
const stage: Record<string, number> = {
  pending: 0,
  negotiating: 1,
  finalized: 2,
  accepted: 2,
  dispatched: 3,
};

const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined;

async function fetchUserQuotes(userId: string) {
  return await createClient()
    .from("quotes")
    .select("*, quote_items(*)")
    .eq("user_id", userId)
    .order("id", { ascending: false });
}

export function MyQuotes({ userId }: { userId: string }) {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [receiptQuote, setReceiptQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: loadErr } = await fetchUserQuotes(userId);
    if (loadErr) setError("Could not load your quotes. Refresh to try again.");
    else setQuotes((data ?? []) as Quote[]);
  }, [userId]);

  useEffect(() => {
    let active = true;
    fetchUserQuotes(userId).then(({ data, error: loadErr }) => {
      if (!active) return;
      if (loadErr) setError("Could not load your quotes. Refresh to try again.");
      else setQuotes((data ?? []) as Quote[]);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  async function respond(id: number, accept: boolean) {
    if (
      !confirm(
        accept ? `Accept the rates on quote #${id}?` : `Decline quote #${id}?`,
      )
    ) {
      return;
    }
    const { error: rpcErr } = await createClient().rpc("respond_to_quote", {
      p_quote: id,
      p_accept: accept,
    });
    setError(rpcErr?.message ?? "");
    await load();
  }

  return (
    <section className="space-y-4">
      <h2 className="canvas-title text-2xl font-bold tracking-tight">
        My quotes
      </h2>
      {error && (
        <p role="alert" className="text-sm font-semibold text-primary">
          {error}
        </p>
      )}
      {quotes?.length === 0 && (
        <p className="canvas-subtitle italic">
          No quotes yet.{" "}
          <Link className="font-semibold not-italic underline" href="/products">
            Browse products
          </Link>
        </p>
      )}
      {quotes?.map((q) => {
        const waUrl = buildWhatsAppUrl(
          BUSINESS_PHONE_TEL,
          formatOrderWhatsAppMessage(q, contactEmail),
        );
        const label = statusMeta[q.status]?.label ?? q.status;

        return (
          <article key={q.id} className="glass space-y-3.5 rounded-3xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold">Quote #{q.id}</h3>
              <span className="glass-chip rounded-full px-3 py-1 text-xs font-bold">
                {label}
              </span>
            </div>
            <p className="text-xs italic text-muted-foreground">
              Sent on {date(q.created_at)}
            </p>
            {q.status in stage && (
              <ol className="grid grid-cols-4 gap-1.5 text-[11px]">
                {steps.map((s, i) => (
                  <li
                    key={s}
                    className={
                      i <= stage[q.status]
                        ? "font-bold text-foreground"
                        : "text-muted-foreground"
                    }
                  >
                    <span
                      className={`mb-1 block h-1.5 rounded-full ${
                        i <= stage[q.status] ? "bg-primary" : "bg-muted"
                      }`}
                    />
                    {s}
                  </li>
                ))}
              </ol>
            )}
            <ul className="divide-y text-[14px]">
              {q.quote_items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 py-2.5">
                  <span>
                    <strong className="font-semibold">{i.name_en}</strong> ×{" "}
                    {i.quantity} {i.uom}
                    {i.requested_rate !== null && (
                      <span className="block text-xs italic text-muted-foreground">
                        You asked {money(Number(i.requested_rate))}
                      </span>
                    )}
                  </span>
                  <span className="whitespace-nowrap font-semibold tabular-nums">
                    {money(
                      isFinal(q.status)
                        ? Number(i.final_negotiated_rate ?? i.base_rate)
                        : Number(i.base_rate),
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <p className="flex justify-between text-base font-bold">
              <span>
                {isFinal(q.status)
                  ? "Final total with GST"
                  : "Estimate at list rates"}
              </span>
              <span className="tabular-nums">
                {money(isFinal(q.status) ? Number(q.total_amount) : listTotal(q))}
              </span>
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button
                asChild
                size="sm"
                className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <a href={waUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" />
                  Send Bill on WhatsApp
                </a>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="rounded-full"
                onClick={() => setReceiptQuote(q)}
              >
                <FileText className="size-4" />
                Bill / Receipt
              </Button>
              {q.status === "finalized" && (
                <>
                  <Button
                    size="sm"
                    className="rounded-full"
                    onClick={() => respond(q.id, true)}
                  >
                    Accept quote
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="rounded-full"
                    onClick={() => respond(q.id, false)}
                  >
                    Decline quote
                  </Button>
                </>
              )}
            </div>
          </article>
        );
      })}
      <ReceiptModal
        quote={receiptQuote}
        onClose={() => setReceiptQuote(null)}
        recipient="owner"
      />
      {receiptQuote && (
        <div className="hidden print:block print-receipt">
          <ReceiptSheet quote={receiptQuote} />
        </div>
      )}
    </section>
  );
}
