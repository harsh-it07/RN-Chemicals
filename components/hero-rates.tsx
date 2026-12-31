"use client";
import { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { money, type Product } from "@/lib/catalog";

export function HeroRates({ products }: { products: Product[] }) {
  const cats = [...new Set(products.map((p) => p.category))].filter((c) => /Chemicals|Brooms|Disposables/.test(c));
  const [cat, setCat] = useState(cats[0]);
  if (!cat) return null;
  return <div className="glass rounded-3xl p-5">
    <div className="flex gap-1 overflow-x-auto">{cats.map((c) =>
      <button key={c} onClick={() => setCat(c)} className="relative whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium">
        {c === cat && <motion.span layoutId="hero" className="absolute inset-0 rounded-full bg-muted" />}<span className="relative">{c}</span></button>)}</div>
    <AnimatePresence mode="wait" initial={false}>
      <motion.ul key={cat} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="mt-3 divide-y">
        {products.filter((p) => p.category === cat).slice(0, 5).map((p) => <li key={p.id}>
          <Link href={`/products/${p.id}`} className="flex justify-between gap-4 py-3 text-sm"><span>{p.name_en}</span><b className="whitespace-nowrap">{money(p.base_rate)}</b></Link></li>)}
      </motion.ul>
    </AnimatePresence>
    <p className="text-xs text-muted-foreground">Rates before GST. Bulk rates are agreed on a call.</p>
  </div>;
}
