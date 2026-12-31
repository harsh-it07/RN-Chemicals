"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Input } from "@/components/ui/input";
import { ProductCard } from "./product-card";
import { lists, type Product } from "@/lib/catalog";

function Pill({ on, group, onClick, children }: { on: boolean; group: string; onClick: () => void; children: React.ReactNode }) {
  return <button aria-pressed={on} onClick={onClick} className={`relative whitespace-nowrap rounded-full px-4 py-2 text-sm ${on ? "text-white" : "text-muted-foreground"}`}>
    {on && <motion.span layoutId={group} className="absolute inset-0 rounded-full bg-primary" />}<span className="relative">{children}</span></button>;
}

export function Catalog({ products }: { products: Product[] }) {
  const [list, setList] = useState("pratap_nagar"), [cat, setCat] = useState(""), [q, setQ] = useState("");
  useEffect(() => setCat(new URLSearchParams(location.search).get("category") ?? ""), []);
  const inList = products.filter((p) => p.price_list === list);
  const term = q.trim().toLowerCase();
  const shown = inList.filter((p) => (!cat || p.category === cat) && `${p.name_en} ${p.name_hi ?? ""}`.toLowerCase().includes(term));
  return <div className="space-y-4">
    <div className="glass inline-flex rounded-full p-1">{Object.entries(lists).map(([k, label]) =>
      <Pill key={k} group="list" on={list === k} onClick={() => { setList(k); setCat(""); }}>{label}</Pill>)}</div>
    <Input aria-label="Search products" placeholder="Search in English or हिन्दी" value={q} onChange={(e) => setQ(e.target.value)} className="glass h-12 rounded-2xl" />
    <div className="flex gap-1 overflow-x-auto pb-1">{["", ...new Set(inList.map((p) => p.category))].map((c) =>
      <Pill key={c} group="cat" on={cat === c} onClick={() => setCat(c)}>{c || "All"}</Pill>)}</div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{shown.map((p) => <ProductCard key={p.id} p={p} />)}</div>
    {!shown.length && <p className="text-muted-foreground">{products.length ? "No items match. Try another word or category." : "The catalog is unavailable right now. Call 94146 95652 for rates."}</p>}
  </div>;
}
