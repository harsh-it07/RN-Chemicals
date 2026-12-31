"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { Check, Copy, FileText, MessageCircle, Phone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ReceiptModal, ReceiptSheet } from "@/components/admin/receipt";
import { setCart, useCart, type CartLine } from "@/lib/cart";
import { money } from "@/lib/catalog";
import {
  clampOrderQty,
  MAX_CART_ITEMS,
  MAX_ORDER_QTY,
  MIN_ORDER_QTY,
  parsePositiveOrderQty,
  parseUnitRate,
} from "@/lib/quantities";
import {
  amountInWordsINR,
  calcOrderTotals,
  round2,
  type Quote,
} from "@/lib/quotes";
import { createClient } from "@/lib/supabase/client";
import { connected, useUser } from "@/lib/use-user";
import {
  BUSINESS_PHONE_DISPLAY,
  BUSINESS_PHONE_TEL,
  buildWhatsAppUrl,
  formatOrderWhatsAppMessage,
} from "@/lib/whatsapp";

type Item = {
  id: number;
  name_en: string;
  uom: string;
  base_rate: number;
  gst_percent: number;
};

const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined;

export function QuoteDrawer() {
  const cart = useCart();
  const { user } = useUser();
  const drag = useDragControls();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [profile, setProfile] = useState<Record<string, string | null>>({});
  const [sentQuote, setSentQuote] = useState<Quote | null>(null);
  const [waPopup, setWaPopup] = useState<"idle" | "opened" | "blocked">("idle");
  const [showReceipt, setShowReceipt] = useState(false);
  const [copiedBill, setCopiedBill] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = cart.map((l) => l.product_id).join();
  const [loaded, setLoaded] = useState("");

  useEffect(() => {
    const show = () => {
      setSentQuote(null);
      setWaPopup("idle");
      setShowReceipt(false);
      setCopiedBill(false);
      setError("");
      setOpen(true);
    };
    addEventListener("quote-open", show);
    return () => removeEventListener("quote-open", show);
  }, []);

  useEffect(() => {
    if (!open || !ids || !connected) return;
    const validIds = ids
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (!validIds.length) return;
    createClient()
      .from("products")
      .select("id,name_en,uom,base_rate,gst_percent")
      .in("id", validIds)
      .then(({ data }) => {
        if (data) {
          setItems(data);
          setLoaded(ids);
        } else {
          setError("Could not load your items. Close and try again.");
        }
      });
  }, [open, ids]);

  useEffect(() => {
    if (user) {
      createClient()
        .from("profiles")
        .select("business_name,phone,address")
        .eq("id", user.id)
        .single()
        .then(({ data }) => setProfile(data ?? {}));
    }
  }, [user]);

  const rows = cart.flatMap((line) => {
    const item = items?.find((i) => i.id === line.product_id);
    return item ? [{ item, line }] : [];
  });
  const total = round2(
    rows.reduce((s, { item, line }) => {
      const taxable = round2(line.quantity * Number(item.base_rate));
      const gst = round2((taxable * Number(item.gst_percent)) / 100);
      return s + round2(taxable + gst);
    }, 0),
  );
  const edit = (id: number, change: Partial<CartLine>) =>
    setCart(cart.map((l) => (l.product_id === id ? { ...l, ...change } : l)));
  const remove = (id: number) =>
    setCart(cart.filter((l) => l.product_id !== id));

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    // Explicitly allowlist checkout fields (defense-in-depth against mass assignment).
    const d = {
      business: String(formData.get("business") ?? "").trim(),
      address: String(formData.get("address") ?? "").trim(),
      phone: String(formData.get("phone") ?? "").trim(),
      note: String(formData.get("note") ?? "").trim(),
    };
    setError("");
    const snapshotRows = [...rows];
    if (!snapshotRows.length || snapshotRows.length > MAX_CART_ITEMS) {
      return setError(`Your cart must contain between 1 and ${MAX_CART_ITEMS} items.`);
    }
    const validatedItems: CartLine[] = [];
    for (const { item, line } of snapshotRows) {
      const qty = parsePositiveOrderQty(line.quantity);
      if (qty === null) {
        return setError(
          `Quantity for ${item.name_en} must be a whole number between ${MIN_ORDER_QTY} and ${MAX_ORDER_QTY.toLocaleString("en-IN")}.`,
        );
      }
      if (line.requested_rate !== undefined) {
        const rate = parseUnitRate(line.requested_rate);
        if (rate === null) {
          return setError(`Enter a valid positive target rate for ${item.name_en}.`);
        }
        validatedItems.push({ product_id: item.id, quantity: qty, requested_rate: rate });
      } else {
        validatedItems.push({ product_id: item.id, quantity: qty });
      }
    }
    setBusy(true);
    const db = createClient();
    const { data, error } = await db.rpc("submit_quote", {
      p_items: validatedItems,
      p_business: d.business,
      p_address: d.address,
      p_phone: d.phone,
      p_note: d.note || null,
    });
    if (error) {
      setBusy(false);
      return setError(error.message);
    }

    const qid = Number(data);
    // Re-fetch authoritative server-side quote & line totals so the bill/receipt matches Postgres to the exact paisa.
    const { data: savedRow } = await db
      .from("quotes")
      .select("*, quote_items(*)")
      .eq("id", qid)
      .single();

    const finalQuote: Quote = savedRow
      ? (savedRow as Quote)
      : {
          id: qid,
          status: "pending",
          total_amount: total,
          business_name: d.business || null,
          delivery_address: d.address,
          phone: d.phone,
          customer_note: d.note || null,
          created_at: new Date().toISOString(),
          quote_items: snapshotRows.map(({ item, line }, idx) => ({
            id: idx + 1,
            product_id: item.id,
            name_en: item.name_en,
            uom: item.uom,
            base_rate: Number(item.base_rate),
            gst_percent: Number(item.gst_percent),
            quantity: line.quantity,
            requested_rate: line.requested_rate ?? null,
            final_negotiated_rate: null,
          })),
        };

    setBusy(false);
    setSentQuote(finalQuote);
    setCart([]);

    // Immediately open WhatsApp to the owner's number with the full bill & receipt pre-filled.
    const waUrl = buildWhatsAppUrl(
      BUSINESS_PHONE_TEL,
      formatOrderWhatsAppMessage(finalQuote, contactEmail),
    );
    const popup = window.open(waUrl, "_blank", "noopener,noreferrer");
    setWaPopup(popup ? "opened" : "blocked");
  }

  const desktop = open && matchMedia("(min-width: 768px)").matches;
  const hidden = desktop ? { x: "100%", y: 0 } : { x: 0, y: "100%" };
  const ownerWaMessage = sentQuote
    ? formatOrderWhatsAppMessage(sentQuote, contactEmail)
    : "";
  const ownerWaUrl = sentQuote
    ? buildWhatsAppUrl(BUSINESS_PHONE_TEL, ownerWaMessage)
    : "";
  const billTotals = sentQuote ? calcOrderTotals(sentQuote.quote_items) : null;

  async function copyBill() {
    if (!ownerWaMessage) return;
    try {
      await navigator.clipboard.writeText(ownerWaMessage);
      setCopiedBill(true);
      setTimeout(() => setCopiedBill(false), 2000);
    } catch {
      setError("Could not copy automatically. Use the WhatsApp or Print button.");
    }
  }

  return (
    <>
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="print-hide fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]"
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.div
                initial={hidden}
                animate={{ x: 0, y: 0 }}
                exit={hidden}
                transition={{ type: "spring", bounce: 0, duration: 0.4 }}
                drag={desktop ? false : "y"}
                dragControls={drag}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.5 }}
                onDragEnd={(_, info) => {
                  if (info.offset.y > 100) setOpen(false);
                }}
                className="print-hide glass bg-background/95! fixed inset-x-0 bottom-0 z-50 flex h-[92dvh] flex-col rounded-t-3xl md:inset-y-0 md:left-auto md:h-dvh md:w-[28rem] md:rounded-l-3xl md:rounded-tr-none"
              >
                <div
                  onPointerDown={(e) => drag.start(e)}
                  className="flex cursor-grab touch-none justify-center pt-3 md:hidden"
                >
                  <span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" />
                </div>
                <div className="flex items-center justify-between px-5 py-3">
                  <Dialog.Title className="text-xl font-bold tracking-tight">
                    Your quote
                  </Dialog.Title>
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label="Close">
                      <X />
                    </Button>
                  </Dialog.Close>
                </div>
                <div className="flex-1 space-y-3 overflow-y-auto px-5 pb-8">
                  {sentQuote && billTotals ? (
                    <div role="status" className="space-y-4 py-4">
                      <div className="space-y-1.5">
                        <h3 className="text-xl font-bold">
                          Bill &amp; Quote #{sentQuote.id} ready
                        </h3>
                        <p className="text-sm text-muted-foreground italic">
                          {waPopup === "opened"
                            ? `WhatsApp opened with your complete bill pre-filled for ${BUSINESS_PHONE_DISPLAY} — just tap Send to deliver the order.`
                            : waPopup === "blocked"
                              ? `Your browser blocked the automatic WhatsApp pop-up. Tap the green button below to open WhatsApp to ${BUSINESS_PHONE_DISPLAY} with your full bill and press Send.`
                              : `Send your complete bill directly to ${BUSINESS_PHONE_DISPLAY} on WhatsApp, or print / save the PDF receipt below.`}
                        </p>
                        {ownerWaUrl.length > 3800 && (
                          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                            Large order detected — if WhatsApp clips any items,
                            tap Copy Full Bill and paste it directly into the
                            chat.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-2">
                        <Button
                          asChild
                          size="lg"
                          className="w-full rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <a
                            href={ownerWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle className="size-4.5" />
                            Send Bill to Owner on WhatsApp
                          </a>
                        </Button>
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            size="lg"
                            variant="secondary"
                            className="w-full rounded-full"
                            onClick={() => setShowReceipt(true)}
                          >
                            <FileText className="size-4" />
                            View / Print Bill
                          </Button>
                          <Button
                            type="button"
                            size="lg"
                            variant="outline"
                            className="w-full rounded-full"
                            onClick={copyBill}
                          >
                            {copiedBill ? (
                              <Check className="size-4" />
                            ) : (
                              <Copy className="size-4" />
                            )}
                            {copiedBill ? "Copied" : "Copy Bill"}
                          </Button>
                        </div>
                        <Button
                          asChild
                          size="lg"
                          variant="ghost"
                          className="w-full rounded-full"
                        >
                          <a href={`tel:${BUSINESS_PHONE_TEL}`}>
                            <Phone className="size-4" />
                            Call {BUSINESS_PHONE_DISPLAY}
                          </a>
                        </Button>
                      </div>

                      <div className="glass space-y-2.5 rounded-2xl p-3.5 text-xs">
                        <div className="flex items-center justify-between border-b pb-2">
                          <span className="font-bold uppercase tracking-wide">
                            Bill Summary #{sentQuote.id}
                          </span>
                          <span className="text-muted-foreground">
                            {sentQuote.quote_items.length}{" "}
                            {sentQuote.quote_items.length === 1
                              ? "item"
                              : "items"}
                          </span>
                        </div>
                        <ul className="divide-y">
                          {billTotals.lines.map((l) => (
                            <li
                              key={l.item.id}
                              className="flex justify-between gap-2 py-1.5"
                            >
                              <span className="min-w-0">
                                <span className="block font-semibold text-foreground">
                                  {l.item.name_en}
                                </span>
                                <span className="text-muted-foreground">
                                  {l.qty} {l.item.uom} × {money(l.unitRate)} (+
                                  {l.gstPercent}% GST)
                                  {l.item.requested_rate !== null
                                    ? ` • Asked ${money(Number(l.item.requested_rate))}`
                                    : ""}
                                </span>
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums">
                                {money(l.lineTotal)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <dl className="space-y-1 border-t pt-2 tabular-nums">
                          <div className="flex justify-between text-muted-foreground">
                            <dt>Taxable Subtotal</dt>
                            <dd>{money(billTotals.subtotal)}</dd>
                          </div>
                          <div className="flex justify-between text-muted-foreground">
                            <dt>CGST (50%) / SGST (50%)</dt>
                            <dd>
                              {money(billTotals.cgst)} / {money(billTotals.sgst)}
                            </dd>
                          </div>
                          <div className="flex justify-between text-sm font-bold text-foreground">
                            <dt>Grand Total (incl. GST)</dt>
                            <dd>{money(billTotals.grandTotal)}</dd>
                          </div>
                        </dl>
                        <p className="text-[11px] italic text-muted-foreground">
                          {amountInWordsINR(billTotals.grandTotal)}
                        </p>
                      </div>

                      <Dialog.Close asChild>
                        <Link
                          href="/account"
                          className="block pt-1 text-center text-sm font-semibold underline underline-offset-4"
                        >
                          Track it in My quotes
                        </Link>
                      </Dialog.Close>
                    </div>
                  ) : !cart.length ? (
                    <p className="py-6 text-muted-foreground italic">
                      Your quote is empty.{" "}
                      <Dialog.Close asChild>
                        <Link
                          href="/products"
                          className="font-semibold not-italic text-foreground underline"
                        >
                          Browse products
                        </Link>
                      </Dialog.Close>
                    </p>
                  ) : !connected ? (
                    <p>
                      Quotes are not connected yet. Please call{" "}
                      {BUSINESS_PHONE_DISPLAY}.
                    </p>
                  ) : !items ? (
                    <p className="text-muted-foreground italic">
                      Loading your items...
                    </p>
                  ) : (
                    <>
                      {rows.map(({ item, line }) => (
                        <div
                          key={item.id}
                          className="glass space-y-2.5 rounded-2xl p-3.5"
                        >
                          <div className="flex justify-between gap-3 text-[14px] font-bold">
                            <span>{item.name_en}</span>
                            <span className="tabular-nums">
                              {money(line.quantity * Number(item.base_rate))}
                            </span>
                          </div>
                          <p className="text-xs italic text-muted-foreground">
                            {money(Number(item.base_rate))} per {item.uom}, plus{" "}
                            {item.gst_percent}% GST
                          </p>
                          <div className="flex items-center gap-2">
                            <Input
                              aria-label={`Quantity of ${item.name_en}`}
                              type="number"
                              inputMode="numeric"
                              min={MIN_ORDER_QTY}
                              max={MAX_ORDER_QTY}
                              step={1}
                              value={line.quantity}
                              className="w-20 text-center font-bold"
                              onChange={(e) =>
                                edit(item.id, {
                                  quantity: clampOrderQty(Number(e.target.value)),
                                })
                              }
                            />
                            <Input
                              aria-label={`Your rate for ${item.name_en}`}
                              type="number"
                              min={0.01}
                              step="0.01"
                              placeholder="Your rate (opt.)"
                              value={line.requested_rate ?? ""}
                              onChange={(e) =>
                                edit(item.id, {
                                  requested_rate: parseUnitRate(e.target.value) ?? undefined,
                                })
                              }
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove ${item.name_en}`}
                              onClick={() => remove(item.id)}
                            >
                              <X />
                            </Button>
                          </div>
                        </div>
                      ))}
                      {loaded === ids &&
                        cart
                          .filter((l) => !items.some((i) => i.id === l.product_id))
                          .map((l) => (
                            <button
                              key={l.product_id}
                              className="text-sm underline"
                              onClick={() => remove(l.product_id)}
                            >
                              Remove an item that is no longer available
                            </button>
                          ))}
                      <div className="flex justify-between text-base font-bold">
                        <span>Estimate at list rates (incl. GST)</span>
                        <span className="tabular-nums">{money(total)}</span>
                      </div>
                      {user ? (
                        <form
                          key={JSON.stringify(profile)}
                          onSubmit={send}
                          className="space-y-2.5"
                        >
                          <Input
                            name="business"
                            aria-label="Business name"
                            placeholder="Business name"
                            defaultValue={profile.business_name ?? ""}
                          />
                          <Input
                            name="phone"
                            aria-label="Phone"
                            type="tel"
                            placeholder="Phone number"
                            pattern="[0-9+ \-]{10,15}"
                            defaultValue={profile.phone ?? ""}
                            required
                          />
                          <Textarea
                            name="address"
                            aria-label="Delivery address"
                            placeholder="Delivery address"
                            minLength={5}
                            defaultValue={profile.address ?? ""}
                            required
                          />
                          <Textarea
                            name="note"
                            aria-label="Note"
                            placeholder="Anything we should know? (optional)"
                            maxLength={1000}
                          />
                          <Button
                            size="lg"
                            className="w-full rounded-full"
                            disabled={busy || loaded !== ids || !rows.length}
                          >
                            {busy
                              ? "Preparing bill..."
                              : "Submit Quote & Send Bill"}
                          </Button>
                          <p className="text-xs italic text-muted-foreground">
                            No payment now. Submitting saves your bill and opens
                            WhatsApp directly to {BUSINESS_PHONE_DISPLAY} with
                            the full itemized order and GST receipt.
                          </p>
                        </form>
                      ) : (
                        <Dialog.Close asChild>
                          <Button
                            asChild
                            size="lg"
                            className="w-full rounded-full"
                          >
                            <Link href="/account?next=quote">
                              Log in to send request
                            </Link>
                          </Button>
                        </Dialog.Close>
                      )}
                    </>
                  )}
                  {error && (
                    <p role="alert" className="text-sm font-semibold text-primary">
                      {error}
                    </p>
                  )}
                </div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>

    <ReceiptModal
      quote={showReceipt ? sentQuote : null}
      onClose={() => setShowReceipt(false)}
      recipient="owner"
    />

    {showReceipt && sentQuote && (
      <div className="hidden print:block print-receipt">
        <ReceiptSheet quote={sentQuote} />
      </div>
    )}
    </>
  );
}
