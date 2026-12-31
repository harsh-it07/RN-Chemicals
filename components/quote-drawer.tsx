"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { setCart, useCart, type CartLine } from "@/lib/cart";
import { createClient } from "@/lib/supabase/client";
import { connected, useUser } from "@/lib/use-user";

type Item = { id: number; name_en: string; uom: string; base_rate: number; gst_percent: number };
const money = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function QuoteDrawer() {
  const cart = useCart(), { user } = useUser(), drag = useDragControls();
  const [open, setOpen] = useState(false), [items, setItems] = useState<Item[] | null>(null);
  const [profile, setProfile] = useState<Record<string, string | null>>({});
  const [sent, setSent] = useState(0), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const ids = cart.map((l) => l.product_id).join();
  const [loaded, setLoaded] = useState("");

  useEffect(() => {
    const show = () => { setSent(0); setError(""); setOpen(true); };
    addEventListener("quote-open", show);
    return () => removeEventListener("quote-open", show);
  }, []);
  useEffect(() => {
    if (!open || !ids || !connected) return;
    createClient().from("products").select("id,name_en,uom,base_rate,gst_percent").in("id", ids.split(",").map(Number))
      .then(({ data }) => { if (data) { setItems(data); setLoaded(ids); } else setError("Could not load your items. Close and try again."); });
  }, [open, ids]);
  useEffect(() => {
    if (user) createClient().from("profiles").select("business_name,phone,address").eq("id", user.id).single().then(({ data }) => setProfile(data ?? {}));
  }, [user]);

  const rows = cart.flatMap((line) => { const item = items?.find((i) => i.id === line.product_id); return item ? [{ item, line }] : []; });
  const total = rows.reduce((s, { item, line }) => s + line.quantity * item.base_rate * (1 + item.gst_percent / 100), 0);
  const edit = (id: number, change: Partial<CartLine>) => setCart(cart.map((l) => (l.product_id === id ? { ...l, ...change } : l)));
  const remove = (id: number) => setCart(cart.filter((l) => l.product_id !== id));

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true); setError("");
    const { data, error } = await createClient().rpc("submit_quote", {
      p_items: rows.map((r) => r.line), p_business: d.business, p_address: d.address, p_phone: d.phone, p_note: d.note || null });
    setBusy(false);
    if (error) return setError(error.message);
    setSent(data); setCart([]);
  }

  const desktop = open && matchMedia("(min-width: 768px)").matches;
  const hidden = desktop ? { x: "100%", y: 0 } : { x: 0, y: "100%" };
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <AnimatePresence>{open && <Dialog.Portal forceMount>
      <Dialog.Overlay asChild forceMount><motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/30" /></Dialog.Overlay>
      <Dialog.Content asChild forceMount aria-describedby={undefined}>
        <motion.div initial={hidden} animate={{ x: 0, y: 0 }} exit={hidden} transition={{ type: "spring", bounce: 0, duration: 0.4 }}
          drag={desktop ? false : "y"} dragControls={drag} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.5 }}
          onDragEnd={(_, info) => { if (info.offset.y > 100) setOpen(false); }}
          className="glass bg-background/90! fixed inset-x-0 bottom-0 z-50 flex h-[92dvh] flex-col rounded-t-3xl md:inset-y-0 md:left-auto md:h-dvh md:w-[28rem] md:rounded-l-3xl md:rounded-tr-none">
          <div onPointerDown={(e) => drag.start(e)} className="flex cursor-grab touch-none justify-center pt-3 md:hidden"><span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" /></div>
          <div className="flex items-center justify-between px-5 py-3">
            <Dialog.Title className="text-xl font-semibold tracking-tight">Your quote</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close"><X /></Button></Dialog.Close>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto px-5 pb-8">
            {sent ? <div role="status" className="space-y-3 py-6">
              <h3 className="text-lg font-semibold">Request #{sent} sent</h3>
              <p className="text-muted-foreground">Our team will review your request and contact you to finalize rates and delivery.</p>
              <Button asChild className="rounded-full"><a href="tel:+919414695652">Call to discuss rates</a></Button>
              <Dialog.Close asChild><Link href="/account" className="block text-sm underline">Track it in My quotes</Link></Dialog.Close>
            </div> : !cart.length ? <p className="py-6 text-muted-foreground">Your quote is empty. <Dialog.Close asChild><Link href="/products" className="underline">Browse products</Link></Dialog.Close></p>
            : !connected ? <p>Quotes are not connected yet. Please call 94146 95652.</p>
            : !items ? <p className="text-muted-foreground">Loading your items</p> : <>
              {rows.map(({ item, line }) => <div key={item.id} className="glass space-y-2 rounded-2xl p-3">
                <div className="flex justify-between gap-3 text-sm font-semibold"><span>{item.name_en}</span><span>{money(line.quantity * item.base_rate)}</span></div>
                <p className="text-xs text-muted-foreground">{money(item.base_rate)} per {item.uom}, plus {item.gst_percent}% GST</p>
                <div className="flex gap-2">
                  <Input aria-label={`Quantity of ${item.name_en}`} type="number" min={1} max={10000} value={line.quantity} className="w-20" onChange={(e) => edit(item.id, { quantity: Math.min(10000, Math.max(1, Math.floor(+e.target.value) || 1)) })} />
                  <Input aria-label={`Your rate for ${item.name_en}`} type="number" min={0.01} step="0.01" placeholder="Your rate (optional)" value={line.requested_rate ?? ""} onChange={(e) => edit(item.id, { requested_rate: +e.target.value > 0 ? +e.target.value : undefined })} />
                  <Button variant="ghost" size="icon" aria-label={`Remove ${item.name_en}`} onClick={() => remove(item.id)}><X /></Button>
                </div>
              </div>)}
              {loaded === ids && cart.filter((l) => !items.some((i) => i.id === l.product_id)).map((l) => <button key={l.product_id} className="text-sm underline" onClick={() => remove(l.product_id)}>Remove an item that is no longer available</button>)}
              <div className="flex justify-between font-semibold"><span>Estimate with GST</span><span>{money(total)}</span></div>
              {user ? <form key={JSON.stringify(profile)} onSubmit={send} className="space-y-2">
                <Input name="business" aria-label="Business name" placeholder="Business name" defaultValue={profile.business_name ?? ""} />
                <Input name="phone" aria-label="Phone" type="tel" placeholder="Phone number" pattern="[0-9+ \-]{10,15}" defaultValue={profile.phone ?? ""} required />
                <Textarea name="address" aria-label="Delivery address" placeholder="Delivery address" minLength={5} defaultValue={profile.address ?? ""} required />
                <Textarea name="note" aria-label="Note" placeholder="Anything we should know? (optional)" maxLength={1000} />
                <Button size="lg" className="w-full rounded-full" disabled={busy || loaded !== ids || !rows.length}>{busy ? "Sending" : "Request for Quote"}</Button>
                <p className="text-xs text-muted-foreground">No payment now. Our team will contact you to finalize rates and delivery.</p>
              </form> : <Dialog.Close asChild><Button asChild size="lg" className="w-full rounded-full"><Link href="/account?next=quote">Log in to send request</Link></Button></Dialog.Close>}
            </>}
            {error && <p role="alert" className="text-sm text-primary">{error}</p>}
          </div>
        </motion.div>
      </Dialog.Content>
    </Dialog.Portal>}</AnimatePresence>
  </Dialog.Root>;
}
