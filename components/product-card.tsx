"use client";
import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Brush,
  Check,
  Heart,
  Layers,
  Minus,
  Package,
  PaintBucket,
  Plus,
  Sparkles,
  SprayCan,
  Trash2,
  Wrench,
} from "lucide-react";
import { money, type Product } from "@/lib/catalog";
import { safeImageSrc } from "@/lib/safe-url";
import { addToQuote, useCart } from "@/lib/cart";
import {
  clampOrderQty,
  MAX_ORDER_QTY,
  MIN_ORDER_QTY,
  parseUnitRate,
} from "@/lib/quantities";
import { toggleSaved, useSaved } from "@/lib/saved";

export function categoryStyle(category: string) {
  if (/Taski/i.test(category)) return { Icon: Sparkles };
  if (/Chemical/i.test(category)) return { Icon: SprayCan };
  if (/Broom/i.test(category)) return { Icon: Brush };
  if (/Tools/i.test(category)) return { Icon: Wrench };
  if (/Duster|Cloth/i.test(category)) return { Icon: Layers };
  if (/Garbage/i.test(category)) return { Icon: Trash2 };
  if (/Bucket/i.test(category)) return { Icon: PaintBucket };
  return { Icon: Package };
}

export function Thumb({
  p,
  className = "",
}: {
  p: Product;
  className?: string;
}) {
  const { Icon } = categoryStyle(p.category);
  const safeSrc = safeImageSrc(p.image_url);
  return (
    <div
      className={`relative grid place-items-center overflow-hidden rounded-2xl border border-black/5 bg-white/70 dark:border-white/10 dark:bg-white/[0.06] ${className}`}
    >
      {safeSrc ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={safeSrc}
          alt={p.name_en}
          loading="lazy"
          className={`size-full transition duration-500 ease-out group-hover:scale-105 ${
            safeSrc.startsWith("/products/") ? "object-cover" : "object-contain p-2"
          }`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
          <div className="glass-chip grid size-14 place-items-center rounded-2xl text-foreground/80">
            <Icon aria-hidden className="size-6" strokeWidth={1.45} />
          </div>
          <span className="text-[11px] font-normal italic uppercase tracking-wider text-muted-foreground">
            {p.uom}
          </span>
        </div>
      )}
    </div>
  );
}

export function ProductCard({
  p,
  className = "",
}: {
  p: Product;
  className?: string;
}) {
  const saved = useSaved().includes(p.id);
  const inQuoteQty = useCart().find((l) => l.product_id === p.id)?.quantity ?? 0;

  const [qty, setQty] = useState(1);
  const [rateInput, setRateInput] = useState("");
  const [justAdded, setJustAdded] = useState(false);

  const parsedRate = parseUnitRate(rateInput);
  const hasCustomRate = parsedRate !== null;
  const effectiveRate = hasCustomRate ? parsedRate : Number(p.base_rate);
  const totalWithGst = qty * effectiveRate * (1 + Number(p.gst_percent) / 100);

  function setSafeQty(next: number) {
    setQty(clampOrderQty(next));
  }

  function handleAdd() {
    if (!addToQuote(p.id, qty, hasCustomRate ? parsedRate : undefined)) return;
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1400);
  }

  function handleSave(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    toggleSaved(p.id);
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className={`glass liquid-refract liquid-hover group flex flex-col rounded-[1.5rem] p-3.5 ${className}`}
    >
      <motion.button
        type="button"
        whileTap={{ scale: 0.86 }}
        aria-label={saved ? `Remove ${p.name_en} from saved` : `Save ${p.name_en}`}
        aria-pressed={saved}
        onClick={handleSave}
        className="glass-pill absolute top-5 right-5 z-10 grid size-10 place-items-center rounded-full"
      >
        <Heart
          className={`size-4.5 transition ${saved ? "fill-primary text-primary" : "text-foreground"}`}
          strokeWidth={1.75}
        />
      </motion.button>

      <Link href={`/products/${p.id}`} className="relative z-[2] block">
        <Thumb p={p} className="aspect-[4/3]" />
        <div className="mt-3 px-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[11px] font-normal italic uppercase tracking-wider text-muted-foreground">
              {p.category}
            </p>
            {inQuoteQty > 0 && (
              <span className="glass-chip shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums">
                In quote: {inQuoteQty}
              </span>
            )}
          </div>
          <h3 className="mt-1 line-clamp-2 min-h-[2.6rem] text-[14px] font-bold leading-snug tracking-tight text-foreground">
            {p.name_en}
          </h3>
          {p.name_hi && (
            <p lang="hi" className="mt-0.5 truncate text-[13px] italic text-muted-foreground">
              {p.name_hi}
            </p>
          )}
          <p className="mt-2 text-lg font-bold tracking-tight text-foreground tabular-nums">
            {money(Number(p.base_rate))}{" "}
            <span className="text-xs font-normal italic text-muted-foreground">
              /{p.uom} • +{p.gst_percent}% GST
            </span>
          </p>
        </div>
      </Link>

      {/* Direct Quantity & Optional Target Rate Controls */}
      <div className="relative z-[2] mt-auto space-y-2.5 px-1 pt-3.5">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">
              Qty ({p.uom})
            </span>
            <div className="flex h-10 items-center rounded-xl border border-input bg-background/70 px-1 dark:bg-white/5">
              <button
                type="button"
                aria-label={`Decrease quantity for ${p.name_en}`}
                onClick={() => setSafeQty(qty - 1)}
                className="grid size-8 shrink-0 place-items-center rounded-lg text-foreground transition hover:bg-muted active:scale-90"
              >
                <Minus className="size-3.5" />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={MIN_ORDER_QTY}
                max={MAX_ORDER_QTY}
                step={1}
                aria-label={`Quantity for ${p.name_en}`}
                value={qty}
                onChange={(e) => setSafeQty(Number(e.target.value))}
                className="min-w-0 flex-1 bg-transparent text-center text-[14px] font-bold text-foreground outline-none tabular-nums"
              />
              <button
                type="button"
                aria-label={`Increase quantity for ${p.name_en}`}
                onClick={() => setSafeQty(qty + 1)}
                className="grid size-8 shrink-0 place-items-center rounded-lg text-foreground transition hover:bg-muted active:scale-90"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          </div>

          <div>
            <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">
              Your rate <span className="font-normal italic">(opt.)</span>
            </span>
            <div className="flex h-10 items-center gap-1 rounded-xl border border-input bg-background/70 px-2.5 dark:bg-white/5">
              <span className="text-xs font-bold text-muted-foreground">₹</span>
              <input
                type="number"
                min={0.01}
                step="0.01"
                aria-label={`Your target rate for ${p.name_en}`}
                placeholder={String(p.base_rate)}
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-[14px] font-bold text-foreground outline-none placeholder:font-normal placeholder:italic placeholder:text-muted-foreground tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="italic text-muted-foreground">Est. incl. GST</span>
          <span className="font-bold text-foreground tabular-nums">
            {money(totalWithGst)}
          </span>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={handleAdd}
          className={`flex h-11 w-full items-center justify-center gap-2 rounded-full text-[14px] font-bold shadow-sm transition-colors ${
            justAdded
              ? "bg-emerald-600 text-white"
              : "bg-foreground text-background hover:opacity-90"
          }`}
        >
          {justAdded ? (
            <>
              <Check className="size-4" strokeWidth={2.4} />
              Added to Quote
            </>
          ) : (
            <>
              <Plus className="size-4" strokeWidth={2.2} />
              Add to Quote
            </>
          )}
        </motion.button>
      </div>
    </motion.article>
  );
}
