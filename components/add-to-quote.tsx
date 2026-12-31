"use client";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addToQuote, openQuote } from "@/lib/cart";
import { money } from "@/lib/catalog";
import {
  clampOrderQty,
  MAX_ORDER_QTY,
  MIN_ORDER_QTY,
  parseUnitRate,
} from "@/lib/quantities";

const presets = [1, 5, 10, 25, 50] as const;

export function AddToQuote({
  id,
  baseRate,
  gstPercent,
  uom,
}: {
  id: number;
  baseRate: number;
  gstPercent: number;
  uom: string;
}) {
  const [qty, setQty] = useState(1);
  const [rateInput, setRateInput] = useState("");
  const [added, setAdded] = useState(0);

  const parsedRate = parseUnitRate(rateInput);
  const hasCustomRate = parsedRate !== null;
  const effectiveRate = hasCustomRate ? parsedRate : baseRate;
  const subtotal = qty * effectiveRate;
  const gstAmount = (subtotal * gstPercent) / 100;
  const total = subtotal + gstAmount;

  function setSafeQty(next: number) {
    setQty(clampOrderQty(next));
  }

  function handleAdd() {
    if (!addToQuote(id, qty, hasCustomRate ? parsedRate : undefined)) return;
    setAdded(qty);
    openQuote();
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Quantity ({uom})
        </span>
        <div className="flex h-12 items-center gap-1 rounded-full border border-input bg-background/70 px-1.5 dark:bg-white/5">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() => setSafeQty(qty - 1)}
            className="grid size-9 shrink-0 place-items-center rounded-full text-foreground transition hover:bg-muted active:scale-90"
          >
            <Minus className="size-4" />
          </button>
          <input
            aria-label="Quantity"
            type="number"
            inputMode="numeric"
            min={MIN_ORDER_QTY}
            max={MAX_ORDER_QTY}
            step={1}
            value={qty}
            onChange={(e) => setSafeQty(Number(e.target.value))}
            className="min-w-0 flex-1 bg-transparent text-center text-[15px] font-bold text-foreground outline-none tabular-nums"
          />
          <button
            type="button"
            aria-label="Increase quantity"
            onClick={() => setSafeQty(qty + 1)}
            className="grid size-9 shrink-0 place-items-center rounded-full text-foreground transition hover:bg-muted active:scale-90"
          >
            <Plus className="size-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {presets.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setSafeQty(n)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition tabular-nums ${
                qty === n ? "glass-active" : "glass-chip hover:opacity-85"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <label className="block space-y-2">
        <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Your target rate{" "}
          <span className="font-normal normal-case italic">
            (optional, excl. GST • list {money(baseRate)})
          </span>
        </span>
        <div className="flex h-12 items-center gap-2 rounded-full border border-input bg-background/70 px-4 dark:bg-white/5">
          <span className="text-sm font-bold text-muted-foreground">₹</span>
          <input
            type="number"
            min={0.01}
            step="0.01"
            placeholder={`Enter your rate (list ${baseRate})`}
            value={rateInput}
            onChange={(e) => setRateInput(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[14px] font-bold text-foreground outline-none placeholder:font-normal placeholder:italic placeholder:text-muted-foreground tabular-nums"
          />
        </div>
      </label>

      <dl className="space-y-1.5 rounded-2xl bg-black/[0.03] p-4 text-[14px] dark:bg-white/[0.05]">
        <div className="flex justify-between text-muted-foreground">
          <dt className="italic">
            Subtotal ({qty} × {money(effectiveRate)})
          </dt>
          <dd className="tabular-nums">{money(subtotal)}</dd>
        </div>
        <div className="flex justify-between text-muted-foreground">
          <dt className="italic">GST ({gstPercent}%)</dt>
          <dd className="tabular-nums">{money(gstAmount)}</dd>
        </div>
        <div className="flex justify-between border-t border-black/10 pt-2 text-base font-bold text-foreground dark:border-white/10">
          <dt>Estimated Total</dt>
          <dd className="tabular-nums">{money(total)}</dd>
        </div>
      </dl>

      <Button size="lg" className="h-12 w-full rounded-full" onClick={handleAdd}>
        Add to Quote
      </Button>
      <p
        role="status"
        className="min-h-5 text-[14px] italic text-muted-foreground"
      >
        {added
          ? `Added ${added} ${uom}${hasCustomRate ? ` at ${money(parsedRate)}` : ""} to your quote.`
          : ""}
      </p>
    </div>
  );
}
