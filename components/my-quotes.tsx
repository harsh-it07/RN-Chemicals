"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { money } from "@/lib/catalog";
import { date, isFinal, listTotal, type Quote } from "@/lib/quotes";

const steps = ["Pending", "Negotiating", "Finalized", "Dispatched"];
const stage: Record<string, number> = { pending: 0, negotiating: 1, finalized: 2, accepted: 2, dispatched: 3 };

export function MyQuotes({ userId }: { userId: string }) {
  const [quotes, setQuotes] = useState<Quote[] | null>(null), [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await createClient().from("quotes").select("*, quote_items(*)").eq("user_id", userId).order("id", { ascending: false });
    if (error) setError("Could not load your quotes. Refresh to try again.");
    else setQuotes(data);
  }, [userId]);
  useEffect(() => { load(); }, [load]);

  async function respond(id: number, accept: boolean) {
    if (!confirm(accept ? `Accept the rates on quote #${id}?` : `Decline quote #${id}?`)) return;
    const { error } = await createClient().rpc("respond_to_quote", { p_quote: id, p_accept: accept });
    setError(error?.message ?? "");
    load();
  }

  return <section className="space-y-3">
    <h2 className="text-2xl font-semibold tracking-tight">My quotes</h2>
    {error && <p role="alert" className="text-sm text-primary">{error}</p>}
    {quotes?.length === 0 && <p className="text-muted-foreground">No quotes yet. <Link className="underline" href="/products">Browse products</Link></p>}
    {quotes?.map((q) => <article key={q.id} className="glass space-y-3 rounded-3xl p-5">
      <div className="flex justify-between"><h3 className="font-semibold">Quote #{q.id}</h3><span className="text-sm capitalize">{q.status}</span></div>
      <p className="text-xs text-muted-foreground">Sent on {date(q.created_at)}</p>
      {q.status in stage && <ol className="grid grid-cols-4 gap-1 text-[11px]">{steps.map((s, i) =>
        <li key={s} className={i <= stage[q.status] ? "font-medium" : "text-muted-foreground"}><span className={`mb-1 block h-1 rounded-full ${i <= stage[q.status] ? "bg-primary" : "bg-muted"}`} />{s}</li>)}</ol>}
      <ul className="divide-y text-sm">{q.quote_items.map((i) => <li key={i.id} className="flex justify-between gap-3 py-2">
        <span>{i.name_en} × {i.quantity}{i.requested_rate ? <span className="block text-xs text-muted-foreground">You asked {money(i.requested_rate)}</span> : null}</span>
        <span className="whitespace-nowrap">{money(isFinal(q.status) ? i.final_negotiated_rate ?? i.base_rate : i.base_rate)}</span></li>)}</ul>
      <p className="flex justify-between font-semibold"><span>{isFinal(q.status) ? "Final total with GST" : "Estimate at list rates"}</span><span>{money(isFinal(q.status) ? q.total_amount : listTotal(q))}</span></p>
      {q.status === "finalized" && <div className="flex gap-2">
        <Button className="rounded-full" onClick={() => respond(q.id, true)}>Accept quote</Button>
        <Button variant="secondary" className="rounded-full" onClick={() => respond(q.id, false)}>Decline quote</Button></div>}
    </article>)}
  </section>;
}
