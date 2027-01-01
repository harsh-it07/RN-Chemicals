"use client";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { Clock, Heart, Search, X } from "lucide-react";
import { ProductCard } from "./product-card";
import { lists, type Product } from "@/lib/catalog";
import { useCart } from "@/lib/cart";
import {
  addRecentSearch,
  clearRecentSearches,
  useRecentSearches,
  useSaved,
} from "@/lib/saved";

const PAGE_SIZE = 24;

function Pill({
  on,
  group,
  onClick,
  children,
}: {
  on: boolean;
  group: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`relative whitespace-nowrap rounded-full px-5 py-2.5 text-[14px] transition ${
        on ? "font-bold text-[#11100e]" : "font-normal text-foreground/85 hover:text-foreground"
      }`}
    >
      {on && (
        <motion.span
          layoutId={group}
          transition={{ type: "spring", stiffness: 460, damping: 34 }}
          className="glass-active absolute inset-0 rounded-full"
        />
      )}
      <span className="relative inline-flex items-center gap-1.5">
        {children}
      </span>
    </button>
  );
}

function CatalogContent({
  products,
  initialCategory = "",
  initialQuery = "",
}: {
  products: Product[];
  initialCategory?: string;
  initialQuery?: string;
}) {
  const savedIds = useSaved();
  const cart = useCart();
  const recent = useRecentSearches();
  const [list, setList] = useState("pratap_nagar");
  const [cat, setCat] = useState(initialCategory);
  const [q, setQ] = useState(initialQuery);
  const [savedOnly, setSavedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);
  const cartQtyMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const line of cart) {
      map.set(line.product_id, (map.get(line.product_id) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const inList = useMemo(
    () => products.filter((p) => p.price_list === list),
    [products, list],
  );
  const categories = useMemo(
    () => ["", ...new Set(inList.map((p) => p.category))],
    [inList],
  );

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return inList.filter((p) => {
      if (savedOnly && !savedSet.has(p.id)) return false;
      if (cat && p.category !== cat) return false;
      if (!term) return true;
      return `${p.name_en} ${p.name_hi ?? ""} ${p.category} ${p.hsn_code ?? ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [inList, cat, q, savedOnly, savedSet]);

  const visible = shown.slice(0, visibleCount);
  const remaining = Math.max(0, shown.length - visible.length);

  function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    addRecentSearch(q);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="glass-pill inline-flex rounded-full p-1.5">
          {Object.entries(lists).map(([k, label]) => (
            <Pill
              key={k}
              group="list"
              on={list === k}
              onClick={() => {
                setList(k);
                setCat("");
                setVisibleCount(PAGE_SIZE);
              }}
            >
              {label}
            </Pill>
          ))}
        </div>

        <button
          type="button"
          aria-pressed={savedOnly}
          onClick={() => {
            setSavedOnly((v) => !v);
            setVisibleCount(PAGE_SIZE);
          }}
          className={`inline-flex h-12 items-center gap-2 rounded-full px-5 text-[14px] font-semibold transition ${
            savedOnly ? "glass-active font-bold" : "glass-pill text-foreground"
          }`}
        >
          <Heart
            className={`size-4 ${savedOnly ? "fill-primary text-primary" : ""}`}
          />
          Saved ({savedIds.length})
        </button>
      </div>

      <form
        onSubmit={onSearchSubmit}
        className="glass-pill liquid-refract flex h-14 items-center gap-3 rounded-full px-5"
      >
        <Search className="size-4.5 shrink-0 text-muted-foreground" />
        <input
          aria-label="Search products"
          placeholder="Search in English, हिन्दी, category, or HSN code..."
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          className="min-w-0 flex-1 bg-transparent text-[14px] font-normal text-foreground outline-none placeholder:italic placeholder:text-muted-foreground"
        />
        {q && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQ("");
              setVisibleCount(PAGE_SIZE);
            }}
            className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" />
          </button>
        )}
      </form>

      {recent.length > 0 && !q && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="canvas-subtitle inline-flex items-center gap-1 text-[11px] font-medium">
            <Clock className="size-3" /> Recent:
          </span>
          {recent.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => {
                setQ(term);
                setVisibleCount(PAGE_SIZE);
              }}
              className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-medium hover:opacity-85"
            >
              {term}
            </button>
          ))}
          <button
            type="button"
            onClick={clearRecentSearches}
            className="canvas-subtitle text-[11px] underline underline-offset-2"
          >
            Clear
          </button>
        </div>
      )}

      <div className="no-scrollbar max-w-full overflow-x-auto pb-1">
        <div className="glass-pill inline-flex w-max gap-1 rounded-full p-1.5">
          {categories.map((c) => (
            <Pill
              key={c || "all"}
              group="cat"
              on={cat === c}
              onClick={() => {
                setCat(c);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              {c || "All"}
            </Pill>
          ))}
        </div>
      </div>

      <p className="canvas-subtitle text-[14px] italic tabular-nums">
        Showing {visible.length} of {shown.length} {shown.length === 1 ? "item" : "items"}
        {cat ? ` in ${cat}` : ""}
        {savedOnly ? " (saved)" : ""}
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
        {visible.map((p) => (
          <ProductCard
            key={p.id}
            p={p}
            saved={savedSet.has(p.id)}
            inQuoteQty={cartQtyMap.get(p.id) ?? 0}
          />
        ))}
      </div>

      {remaining > 0 && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="glass-pill liquid-hover h-12 rounded-full px-8 text-[14px] font-bold text-foreground"
          >
            Show more products ({remaining} remaining)
          </button>
        </div>
      )}

      {!shown.length && (
        <div className="glass rounded-3xl p-8 text-center text-sm text-muted-foreground">
          {products.length
            ? savedOnly
              ? "No saved items in this list yet. Tap the heart on any product to save it."
              : "No items match. Try another word or category."
            : "The catalog is unavailable right now. Call 94146 95652 for rates."}
        </div>
      )}
    </div>
  );
}

function CatalogFromUrl({ products }: { products: Product[] }) {
  const sp = useSearchParams();
  const initialCategory = sp.get("category") ?? "";
  const initialQuery = sp.get("q") ?? "";
  return (
    <CatalogContent
      key={`${initialCategory}|${initialQuery}`}
      products={products}
      initialCategory={initialCategory}
      initialQuery={initialQuery}
    />
  );
}

export function Catalog({ products }: { products: Product[] }) {
  return (
    <Suspense fallback={<CatalogContent products={products} />}>
      <CatalogFromUrl products={products} />
    </Suspense>
  );
}
