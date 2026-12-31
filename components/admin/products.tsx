"use client";
import { useMemo, useState } from "react";
import {
  Download,
  Eye,
  EyeOff,
  Minus,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { lists, money, type Product } from "@/lib/catalog";
import {
  MAX_STOCK_QTY,
  MIN_STOCK_QTY,
  parseStockQty,
  parseUnitRate,
} from "@/lib/quantities";
import { safeImageSrc } from "@/lib/safe-url";
import { downloadCsv } from "@/lib/quotes";

export type AdminProduct = Omit<Product, "category"> & {
  stock: number | null;
  is_active: boolean;
  created_at?: string;
};

export type AdminCategory = { id: number; name: string };

type StockFilter =
  | "all"
  | "active"
  | "low"
  | "out"
  | "untracked"
  | "hidden";

type ProductForm = {
  id?: number;
  name_en: string;
  name_hi: string;
  uom: string;
  hsn_code: string;
  description: string;
  base_rate: string;
  gst_percent: string;
  category_id: string;
  price_list: string;
  stock: string;
  image_url: string;
  is_active: boolean;
};

const LOW_STOCK_THRESHOLD = 10;
const PAGE_SIZE = 50;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const blankForm: ProductForm = {
  name_en: "",
  name_hi: "",
  uom: "PCS",
  hsn_code: "",
  description: "",
  base_rate: "",
  gst_percent: "18",
  category_id: "",
  price_list: "pratap_nagar",
  stock: "",
  image_url: "",
  is_active: true,
};

function toForm(p: AdminProduct): ProductForm {
  return {
    id: p.id,
    name_en: p.name_en,
    name_hi: p.name_hi ?? "",
    uom: p.uom,
    hsn_code: p.hsn_code ?? "",
    description: p.description ?? "",
    base_rate: String(p.base_rate),
    gst_percent: String(p.gst_percent),
    category_id: String(p.category_id),
    price_list: p.price_list,
    stock: p.stock === null ? "" : String(p.stock),
    image_url: p.image_url ?? "",
    is_active: p.is_active,
  };
}

function stockBadge(stock: number | null) {
  if (stock === null) {
    return {
      label: "Untracked",
      cls: "border-slate-500/30 bg-slate-500/10 text-muted-foreground",
    };
  }
  if (stock === 0) {
    return {
      label: "Out of stock",
      cls: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-300",
    };
  }
  if (stock <= LOW_STOCK_THRESHOLD) {
    return {
      label: `Low: ${stock}`,
      cls: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    };
  }
  return {
    label: `In stock: ${stock}`,
    cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  };
}

export function Products({
  items,
  categories,
  reload,
  stockFilter,
  onStockFilterChange,
}: {
  items: AdminProduct[];
  categories: AdminCategory[];
  reload: () => Promise<void>;
  stockFilter: StockFilter;
  onStockFilterChange: (next: StockFilter) => void;
}) {
  const [form, setForm] = useState<ProductForm>(blankForm);
  const [q, setQ] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [listFilter, setListFilter] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stockDrafts, setStockDrafts] = useState<Record<number, string>>({});
  const [newCategory, setNewCategory] = useState("");
  const [addingCat, setAddingCat] = useState(false);

  const catNames = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const counts = useMemo(() => {
    let active = 0;
    let hidden = 0;
    let low = 0;
    let out = 0;
    let untracked = 0;
    for (const p of items) {
      if (p.is_active) active++;
      else hidden++;
      if (p.stock === null) untracked++;
      else if (p.stock === 0) out++;
      else if (p.stock <= LOW_STOCK_THRESHOLD) low++;
    }
    return { total: items.length, active, hidden, low, out, untracked };
  }, [items]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items.filter((p) => {
      if (stockFilter === "active" && !p.is_active) return false;
      if (stockFilter === "hidden" && p.is_active) return false;
      if (stockFilter === "out" && p.stock !== 0) return false;
      if (
        stockFilter === "low" &&
        (p.stock === null || p.stock <= 0 || p.stock > LOW_STOCK_THRESHOLD)
      ) {
        return false;
      }
      if (stockFilter === "untracked" && p.stock !== null) return false;
      if (catFilter && String(p.category_id) !== catFilter) return false;
      if (listFilter && p.price_list !== listFilter) return false;
      if (!term) return true;
      const cat = catNames.get(p.category_id) ?? "";
      return `${p.name_en} ${p.name_hi ?? ""} ${p.hsn_code ?? ""} ${cat}`
        .toLowerCase()
        .includes(term);
    });
  }, [items, q, stockFilter, catFilter, listFilter, catNames]);

  const shown = filtered.slice(0, visibleCount);
  const previewRate = Number(form.base_rate) || 0;
  const previewGst = Number(form.gst_percent) || 0;
  const previewTotal = previewRate * (1 + previewGst / 100);

  function setField<K extends keyof ProductForm>(k: K, v: ProductForm[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const baseRate = parseUnitRate(form.base_rate);
    const gstPercent = Number(form.gst_percent);
    const categoryId = Number(form.category_id);
    const stockParsed = parseStockQty(form.stock);

    if (!categoryId || baseRate === null) {
      return setMsg("Choose a category and enter a valid positive base rate.");
    }
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 40) {
      return setMsg("GST must be between 0% and 40%.");
    }
    if (!stockParsed.ok) {
      return setMsg(stockParsed.error);
    }
    const rawImageUrl = form.image_url.trim();
    const validatedImageUrl = rawImageUrl ? safeImageSrc(rawImageUrl) : null;
    if (rawImageUrl && !validatedImageUrl) {
      return setMsg("Image URL must be an https:// URL or a /products/... path.");
    }
    const stock = stockParsed.value;

    const row = {
      name_en: form.name_en.trim(),
      name_hi: form.name_hi.trim() || null,
      uom: form.uom.trim(),
      hsn_code: form.hsn_code.trim() || null,
      description: form.description.trim() || null,
      base_rate: baseRate,
      gst_percent: gstPercent,
      category_id: categoryId,
      price_list: form.price_list,
      stock,
      image_url: validatedImageUrl,
      is_active: form.is_active,
    };

    setSaving(true);
    setMsg("");
    const table = createClient().from("products");
    const { error } = form.id
      ? await table.update(row).eq("id", form.id)
      : await table.insert(row);
    setSaving(false);

    if (error) return setMsg(error.message);
    setMsg(
      form.id
        ? "Product updated. The public catalog refreshes within a minute."
        : "Product added. The public catalog refreshes within a minute.",
    );
    setForm(blankForm);
    await reload();
  }

  async function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    setAddingCat(true);
    const { data, error } = await createClient()
      .from("categories")
      .insert({ name })
      .select("id")
      .single();
    setAddingCat(false);
    if (error) return setMsg(error.message);
    setNewCategory("");
    await reload();
    if (data?.id) setField("category_id", String(data.id));
    setMsg(`Category "${name}" added.`);
  }

  async function uploadPhoto(file?: File) {
    if (!file) return;
    if (!ALLOWED_MIME.has(file.type)) {
      return setMsg("Please choose a JPG, PNG, or WebP image.");
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      return setMsg("Image must be between 1 byte and 2 MB.");
    }
    setUploading(true);
    setMsg("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/upload-image", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      setUploading(false);
      if (!res.ok || !json.url) {
        return setMsg(json.error ?? "Photo upload failed. Please try again.");
      }
      setField("image_url", json.url);
      setMsg("Photo uploaded and signature verified. Click Save product to apply it.");
    } catch {
      setUploading(false);
      setMsg("Network error during photo upload. Please try again.");
    }
  }

  async function removeProduct() {
    if (!form.id) return;
    if (!confirm(`Delete "${form.name_en}"? Old orders keep their item copy.`)) {
      return;
    }
    setSaving(true);
    const { error } = await createClient().from("products").delete().eq("id", form.id);
    setSaving(false);
    if (error) return setMsg(error.message);
    setMsg("Product deleted.");
    setForm(blankForm);
    await reload();
  }

  async function updateStock(product: AdminProduct, rawValue: string) {
    const parsed = parseStockQty(rawValue);
    if (!parsed.ok) {
      return setMsg(`${product.name_en}: ${parsed.error}`);
    }
    const nextStock = parsed.value;
    setBusyId(product.id);
    const { error } = await createClient()
      .from("products")
      .update({ stock: nextStock })
      .eq("id", product.id);
    setBusyId(null);
    if (error) return setMsg(error.message);
    setStockDrafts((d) => {
      const copy = { ...d };
      delete copy[product.id];
      return copy;
    });
    setMsg(
      `${product.name_en}: stock set to ${nextStock === null ? "untracked" : nextStock}.`,
    );
    await reload();
  }

  async function adjustStock(product: AdminProduct, delta: number) {
    let base = product.stock ?? 0;
    if (stockDrafts[product.id] !== undefined) {
      const parsed = parseStockQty(stockDrafts[product.id]);
      if (!parsed.ok) return setMsg(`${product.name_en}: ${parsed.error}`);
      base = parsed.value ?? 0;
    }
    const next = base + delta;
    if (next < MIN_STOCK_QTY || next > MAX_STOCK_QTY) {
      return setMsg(
        `${product.name_en}: stock must stay between ${MIN_STOCK_QTY} and ${MAX_STOCK_QTY.toLocaleString("en-IN")}.`,
      );
    }
    await updateStock(product, String(next));
  }

  async function toggleActive(product: AdminProduct) {
    setBusyId(product.id);
    const { error } = await createClient()
      .from("products")
      .update({ is_active: !product.is_active })
      .eq("id", product.id);
    setBusyId(null);
    if (error) return setMsg(error.message);
    setMsg(
      `${product.name_en} is now ${!product.is_active ? "visible" : "hidden"} on the website.`,
    );
    await reload();
  }

  function exportInventoryCsv() {
    downloadCsv(`rn-chemicals-inventory-${new Date().toISOString().slice(0, 10)}.csv`, [
      [
        "ID",
        "Name (EN)",
        "Name (HI)",
        "Category",
        "Price List",
        "Unit",
        "HSN Code",
        "Base Rate (INR)",
        "GST %",
        "Total with GST (INR)",
        "Stock",
        "Active",
      ],
      ...filtered.map((p) => [
        p.id,
        p.name_en,
        p.name_hi ?? "",
        catNames.get(p.category_id) ?? "",
        lists[p.price_list as keyof typeof lists] ?? p.price_list,
        p.uom,
        p.hsn_code ?? "",
        Number(p.base_rate).toFixed(2),
        Number(p.gst_percent),
        (Number(p.base_rate) * (1 + Number(p.gst_percent) / 100)).toFixed(2),
        p.stock === null ? "Untracked" : p.stock,
        p.is_active ? "Yes" : "No",
      ]),
    ]);
  }

  const filterChips: { id: StockFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.total },
    { id: "active", label: "Active", count: counts.active },
    { id: "low", label: `Low (≤${LOW_STOCK_THRESHOLD})`, count: counts.low },
    { id: "out", label: "Out of stock", count: counts.out },
    { id: "untracked", label: "Untracked", count: counts.untracked },
    { id: "hidden", label: "Hidden", count: counts.hidden },
  ];

  const selectCls =
    "glass h-9 w-full rounded-xl px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                onStockFilterChange(chip.id);
                setVisibleCount(PAGE_SIZE);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                stockFilter === chip.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "glass text-muted-foreground hover:text-foreground"
              }`}
            >
              {chip.label} <span className="opacity-80">({chip.count})</span>
            </button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="rounded-full"
          onClick={exportInventoryCsv}
          disabled={!filtered.length}
        >
          <Download />
          Export CSV ({filtered.length})
        </Button>
      </div>

      {msg && (
        <p
          role="status"
          className="glass rounded-2xl px-4 py-2.5 text-sm font-medium"
        >
          {msg}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,360px)_1fr]">
        <form
          onSubmit={save}
          className="glass space-y-3 rounded-3xl p-5 text-sm lg:sticky lg:top-20"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">
              {form.id ? `Edit product #${form.id}` : "Add new product"}
            </h2>
            {form.id && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setForm(blankForm)}
              >
                New
              </Button>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-muted-foreground">Product name *</span>
            <Input
              required
              value={form.name_en}
              onChange={(e) => setField("name_en", e.target.value)}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-foreground">Hindi name</span>
            <Input
              value={form.name_hi}
              onChange={(e) => setField("name_hi", e.target.value)}
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Unit *</span>
              <Input
                required
                placeholder="PCS / 5 LTR / KG"
                value={form.uom}
                onChange={(e) => setField("uom", e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">HSN code</span>
              <Input
                value={form.hsn_code}
                onChange={(e) => setField("hsn_code", e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">
                Base rate (excl. GST) *
              </span>
              <Input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={form.base_rate}
                onChange={(e) => setField("base_rate", e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">GST %</span>
              <select
                className={selectCls}
                value={form.gst_percent}
                onChange={(e) => setField("gst_percent", e.target.value)}
              >
                {[0, 5, 18, 40].map((g) => (
                  <option key={g} value={g}>
                    {g}%
                  </option>
                ))}
              </select>
            </label>
          </div>

          {previewRate > 0 && (
            <p className="rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground">
              Selling rate incl. GST:{" "}
              <strong className="text-foreground tabular-nums">
                {money(previewTotal)}
              </strong>{" "}
              per {form.uom || "unit"}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Price list</span>
              <select
                className={selectCls}
                value={form.price_list}
                onChange={(e) => setField("price_list", e.target.value)}
              >
                {Object.entries(lists).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">
                Stock qty (blank = untracked)
              </span>
              <Input
                type="number"
                inputMode="numeric"
                min={MIN_STOCK_QTY}
                max={MAX_STOCK_QTY}
                step="1"
                placeholder="e.g. 50"
                value={form.stock}
                onChange={(e) => setField("stock", e.target.value)}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Category *</span>
              <select
                required
                className={selectCls}
                value={form.category_id}
                onChange={(e) => setField("category_id", e.target.value)}
              >
                <option value="">Choose category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-1.5">
              <Input
                aria-label="New category name"
                placeholder="+ Add new category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={addingCat || !newCategory.trim()}
                onClick={addCategory}
              >
                Add
              </Button>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-muted-foreground">Description</span>
            <Textarea
              rows={2}
              value={form.description}
              onChange={(e) => setField("description", e.target.value)}
            />
          </label>

          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Upload className="size-3.5" /> Photo (JPG/PNG/WebP, max 2 MB)
              </span>
              <Input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploading}
                onChange={(e) => uploadPhoto(e.target.files?.[0])}
              />
            </label>
            {safeImageSrc(form.image_url) && (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={safeImageSrc(form.image_url)!}
                  alt="Product preview"
                  className="h-16 w-16 rounded-xl border object-cover"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setField("image_url", "")}
                >
                  Remove photo
                </Button>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setField("is_active", e.target.checked)}
            />
            Show on the public website
          </label>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="submit"
              className="flex-1 rounded-full"
              disabled={saving || uploading}
            >
              {saving ? "Saving..." : form.id ? "Update product" : "Add product"}
            </Button>
            {form.id && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-full"
                  onClick={() => setForm(blankForm)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Delete product"
                  disabled={saving}
                  onClick={removeProduct}
                  className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-700"
                >
                  <Trash2 />
                </Button>
              </>
            )}
          </div>
        </form>

        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_170px_160px]">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                aria-label="Search inventory"
                placeholder={`Search ${items.length} products, Hindi name, HSN...`}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                className="pl-9"
              />
            </div>
            <select
              aria-label="Filter by category"
              className={selectCls}
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by price list"
              className={selectCls}
              value={listFilter}
              onChange={(e) => {
                setListFilter(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <option value="">All price lists</option>
              {Object.entries(lists).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            {shown.map((p) => {
              const badge = stockBadge(p.stock);
              const draftVal =
                stockDrafts[p.id] !== undefined
                  ? stockDrafts[p.id]
                  : p.stock === null
                    ? ""
                    : String(p.stock);
              const draftChanged = stockDrafts[p.id] !== undefined;
              const isBusy = busyId === p.id;
              const priceIncl =
                Number(p.base_rate) * (1 + Number(p.gst_percent) / 100);

              return (
                <div
                  key={p.id}
                  className={`glass flex flex-col gap-3 rounded-2xl p-3.5 text-sm transition sm:flex-row sm:items-center sm:justify-between ${
                    !p.is_active ? "opacity-70" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {safeImageSrc(p.image_url) ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={safeImageSrc(p.image_url)!}
                        alt={p.name_en}
                        className="size-11 shrink-0 rounded-xl border object-cover"
                      />
                    ) : (
                      <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-xs font-semibold text-muted-foreground">
                        {p.uom.slice(0, 3).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{p.name_en}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {catNames.get(p.category_id) ?? "Other"} •{" "}
                        {lists[p.price_list as keyof typeof lists] ?? p.price_list}
                        {p.hsn_code ? ` • HSN ${p.hsn_code}` : ""}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {money(Number(p.base_rate))} + {p.gst_percent}% GST (
                          {money(priceIncl)}) / {p.uom}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        aria-label={`Decrease stock for ${p.name_en}`}
                        disabled={isBusy || (p.stock ?? 0) === 0 && !draftChanged}
                        onClick={() => adjustStock(p, -1)}
                      >
                        <Minus />
                      </Button>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={MIN_STOCK_QTY}
                        max={MAX_STOCK_QTY}
                        step="1"
                        aria-label={`Stock for ${p.name_en}`}
                        placeholder="—"
                        value={draftVal}
                        onChange={(e) =>
                          setStockDrafts((d) => ({ ...d, [p.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            updateStock(p, draftVal);
                          }
                        }}
                        className="h-7 w-16 px-2 text-center text-xs tabular-nums"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        aria-label={`Increase stock for ${p.name_en}`}
                        disabled={isBusy}
                        onClick={() => adjustStock(p, 1)}
                      >
                        <Plus />
                      </Button>
                      {draftChanged && (
                        <Button
                          type="button"
                          size="xs"
                          disabled={isBusy}
                          onClick={() => updateStock(p, draftVal)}
                        >
                          Save
                        </Button>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={
                        p.is_active
                          ? `Hide ${p.name_en} from site`
                          : `Show ${p.name_en} on site`
                      }
                      disabled={isBusy}
                      onClick={() => toggleActive(p)}
                    >
                      {p.is_active ? <Eye /> : <EyeOff />}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      className="rounded-full"
                      onClick={() => {
                        setForm(toForm(p));
                        setMsg("");
                        scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              );
            })}

            {!filtered.length && (
              <p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">
                No products match your current filters.
              </p>
            )}

            {filtered.length > shown.length && (
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                >
                  Show {Math.min(PAGE_SIZE, filtered.length - shown.length)} more
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setVisibleCount(filtered.length)}
                >
                  Show all ({filtered.length})
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
