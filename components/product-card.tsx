import Link from "next/link";
import { SprayCan, Brush, Trash2, Package, PaintBucket } from "lucide-react";
import { money, type Product } from "@/lib/catalog";

export function Thumb({ p, className = "" }: { p: Product; className?: string }) {
  const Icon = /Chemical|Taski/.test(p.category) ? SprayCan : /Broom|Tools|Duster/.test(p.category) ? Brush : /Garbage/.test(p.category) ? Trash2 : /Bucket/.test(p.category) ? PaintBucket : Package;
  return <div className={`grid place-items-center overflow-hidden rounded-2xl bg-white/60 dark:bg-white/5 ${className}`}>
    {p.image_url ? <img src={p.image_url} alt={p.name_en} loading="lazy" className="size-full object-contain" /> : <Icon aria-hidden className="size-1/4 text-primary/60" strokeWidth={1.25} />}
  </div>;
}

export function ProductCard({ p }: { p: Product }) {
  return <Link href={`/products/${p.id}`} className="glass flex flex-col rounded-3xl p-3 transition hover:scale-[1.02]">
    <Thumb p={p} className="aspect-square" />
    <h3 className="mt-3 text-sm font-semibold leading-snug">{p.name_en}</h3>
    {p.name_hi && <p lang="hi" className="text-xs text-muted-foreground">{p.name_hi}</p>}
    <p className="mt-auto pt-3 text-lg font-semibold tracking-tight">{money(p.base_rate)} <span className="text-xs font-normal text-muted-foreground">per {p.uom}</span></p>
    <p className="text-xs text-muted-foreground">plus {p.gst_percent}% GST</p>
  </Link>;
}
