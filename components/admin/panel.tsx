"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  MessageCircle,
  Package,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { money } from "@/lib/catalog";
import { safeMailtoHref, safeTelHref } from "@/lib/safe-url";
import {
  calcOrderTotals,
  date,
  downloadCsv,
  orderGroups,
  statusMeta,
  type OrderGroup,
} from "@/lib/quotes";
import { buildInquiryWhatsAppUrl } from "@/lib/whatsapp";
import { OrderCard, type AdminQuote } from "./quotes";
import {
  Products,
  type AdminCategory,
  type AdminProduct,
} from "./products";
import { ReceiptModal, ReceiptSheet } from "./receipt";

type Tab = "orders" | "inventory" | "messages";
type StockFilter = "all" | "active" | "low" | "out" | "untracked" | "hidden";
type DateFilter = "all" | "today" | "7d" | "30d";
type SortMode = "newest" | "oldest" | "highest";

type Message = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  message: string;
  created_at?: string;
};

async function fetchAdminSnapshot() {
  const db = createClient();
  const [quotesRes, messagesRes, productsRes, categoriesRes] =
    await Promise.all([
      db
        .from("quotes")
        .select("*, quote_items(*), quote_notes(id,body,created_at)")
        .order("id", { ascending: false }),
      db
        .from("contact_messages")
        .select("*")
        .order("id", { ascending: false }),
      db.from("products").select("*").order("name_en"),
      db.from("categories").select("id,name").order("name"),
    ]);

  return {
    quotes: (quotesRes.data ?? []) as AdminQuote[],
    messages: (messagesRes.data ?? []) as Message[],
    products: (productsRes.data ?? []) as AdminProduct[],
    categories: (categoriesRes.data ?? []) as AdminCategory[],
    hasError: Boolean(
      quotesRes.error ||
        messagesRes.error ||
        productsRes.error ||
        categoriesRes.error,
    ),
  };
}

function matchesDateFilter(iso: string, filter: DateFilter): boolean {
  if (filter === "all") return true;
  const created = new Date(iso);
  const now = new Date();
  if (filter === "today") {
    return created.toDateString() === now.toDateString();
  }
  const days = filter === "7d" ? 7 : 30;
  return now.getTime() - created.getTime() <= days * 24 * 60 * 60 * 1000;
}

export function AdminPanel() {
  const [tab, setTab] = useState<Tab>("orders");
  const [group, setGroup] = useState<OrderGroup>("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [msgSearch, setMsgSearch] = useState("");

  const [quotes, setQuotes] = useState<AdminQuote[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [receiptQuote, setReceiptQuote] = useState<AdminQuote | null>(null);

  const applySnapshot = useCallback(
    (snap: Awaited<ReturnType<typeof fetchAdminSnapshot>>) => {
      setQuotes(snap.quotes);
      setMessages(snap.messages);
      setProducts(snap.products);
      setCategories(snap.categories);
      setError(
        snap.hasError
          ? "Could not load everything. Click Refresh to try again."
          : "",
      );
      setLoading(false);
    },
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const snap = await fetchAdminSnapshot();
    applySnapshot(snap);
  }, [applySnapshot]);

  useEffect(() => {
    let active = true;
    fetchAdminSnapshot().then((snap) => {
      if (active) applySnapshot(snap);
    });
    return () => {
      active = false;
    };
  }, [applySnapshot]);

  const stockByProductId = useMemo(
    () => new Map(products.map((p) => [p.id, p.stock])),
    [products],
  );

  const kpis = useMemo(() => {
    const currentOrders = quotes.filter((q) =>
      ["pending", "negotiating"].includes(q.status),
    );
    const acceptedOrders = quotes.filter((q) => q.status === "accepted");
    const doneOrders = quotes.filter((q) => q.status === "dispatched");
    const lowCount = products.filter(
      (p) => p.stock !== null && p.stock > 0 && p.stock <= 10,
    ).length;
    const outCount = products.filter((p) => p.stock === 0).length;

    const sumTotal = (list: AdminQuote[]) =>
      list.reduce((s, q) => s + Number(q.total_amount), 0);

    return {
      currentCount: currentOrders.length,
      currentValue: sumTotal(currentOrders),
      acceptedCount: acceptedOrders.length,
      acceptedValue: sumTotal(acceptedOrders),
      doneCount: doneOrders.length,
      doneRevenue: sumTotal(doneOrders),
      lowCount,
      outCount,
      lowOrOut: lowCount + outCount,
    };
  }, [quotes, products]);

  const groupCounts = useMemo(() => {
    const counts = new Map<OrderGroup, number>();
    for (const g of orderGroups) {
      counts.set(
        g.id,
        g.statuses
          ? quotes.filter((q) => g.statuses!.includes(q.status)).length
          : quotes.length,
      );
    }
    return counts;
  }, [quotes]);

  const filteredOrders = useMemo(() => {
    const groupDef = orderGroups.find((g) => g.id === group);
    const term = orderSearch.trim().toLowerCase();

    const list = quotes.filter((q) => {
      if (groupDef?.statuses && !groupDef.statuses.includes(q.status)) {
        return false;
      }
      if (!matchesDateFilter(q.created_at, dateFilter)) return false;
      if (!term) return true;
      const itemText = q.quote_items.map((i) => i.name_en).join(" ");
      return `#${q.id} ${q.business_name ?? ""} ${q.phone} ${q.delivery_address} ${q.customer_note ?? ""} ${itemText}`
        .toLowerCase()
        .includes(term);
    });

    if (sortMode === "oldest") {
      return [...list].sort((a, b) => a.id - b.id);
    }
    if (sortMode === "highest") {
      return [...list].sort(
        (a, b) => Number(b.total_amount) - Number(a.total_amount),
      );
    }
    return list;
  }, [quotes, group, orderSearch, dateFilter, sortMode]);

  const filteredMessages = useMemo(() => {
    const term = msgSearch.trim().toLowerCase();
    if (!term) return messages;
    return messages.filter((m) =>
      `${m.name} ${m.phone} ${m.email ?? ""} ${m.message}`
        .toLowerCase()
        .includes(term),
    );
  }, [messages, msgSearch]);

  function exportOrdersCsv() {
    downloadCsv(`rn-chemicals-orders-${new Date().toISOString().slice(0, 10)}.csv`, [
      [
        "Order ID",
        "Date",
        "Status",
        "Business Name",
        "Phone",
        "Delivery Address",
        "Items Count",
        "Taxable Subtotal (INR)",
        "Total GST (INR)",
        "Grand Total (INR)",
        "Customer Note",
      ],
      ...filteredOrders.map((q) => {
        const totals = calcOrderTotals(q.quote_items);
        return [
          q.id,
          date(q.created_at),
          statusMeta[q.status]?.label ?? q.status,
          q.business_name ?? "",
          q.phone,
          q.delivery_address,
          q.quote_items.length,
          totals.subtotal.toFixed(2),
          totals.gstTotal.toFixed(2),
          totals.grandTotal.toFixed(2),
          q.customer_note ?? "",
        ];
      }),
    ]);
  }

  async function deleteMessage(id: number) {
    if (!confirm("Delete this customer message?")) return;
    const { error: delErr } = await createClient()
      .from("contact_messages")
      .delete()
      .eq("id", id);
    if (delErr) {
      setError(`Could not delete message: ${delErr.message}`);
      return;
    }
    await load();
  }

  const selectCls =
    "glass h-9 rounded-full px-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

  return (
    <>
      <div className="print-hide space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="canvas-title text-4xl font-semibold tracking-tight">
              Admin Dashboard
            </h1>
            <p className="canvas-subtitle mt-1 text-sm">
              Manage inventory, order history, GST receipts, and WhatsApp order
              updates.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="rounded-full"
            disabled={loading}
            onClick={load}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              setTab("orders");
              setGroup("current");
            }}
            className="glass rounded-2xl p-4 text-left transition hover:scale-[1.01]"
          >
            <p className="text-xs text-muted-foreground">Current / Pending</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {kpis.currentCount}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {money(kpis.currentValue)} in pipeline
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab("orders");
              setGroup("accepted");
            }}
            className="glass rounded-2xl p-4 text-left transition hover:scale-[1.01]"
          >
            <p className="text-xs text-muted-foreground">
              Accepted (To Dispatch)
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {kpis.acceptedCount}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {money(kpis.acceptedValue)} confirmed
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab("orders");
              setGroup("done");
            }}
            className="glass rounded-2xl p-4 text-left transition hover:scale-[1.01]"
          >
            <p className="text-xs text-muted-foreground">Done / Dispatched</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {money(kpis.doneRevenue)}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {kpis.doneCount} completed{" "}
              {kpis.doneCount === 1 ? "order" : "orders"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab("inventory");
              setStockFilter(
                kpis.outCount > 0 ? "out" : kpis.lowCount > 0 ? "low" : "all",
              );
            }}
            className="glass rounded-2xl p-4 text-left transition hover:scale-[1.01]"
          >
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Package className="size-3.5" /> Inventory Alerts
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {kpis.lowOrOut}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {kpis.outCount} out • {kpis.lowCount} low • {products.length} total
            </p>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={tab === "orders" ? "default" : "secondary"}
            className="rounded-full"
            onClick={() => setTab("orders")}
          >
            Orders ({quotes.length})
          </Button>
          <Button
            type="button"
            variant={tab === "inventory" ? "default" : "secondary"}
            className="rounded-full"
            onClick={() => setTab("inventory")}
          >
            Inventory ({products.length})
          </Button>
          <Button
            type="button"
            variant={tab === "messages" ? "default" : "secondary"}
            className="rounded-full"
            onClick={() => setTab("messages")}
          >
            Messages ({messages.length})
          </Button>
        </div>

        {error && (
          <p role="alert" className="glass rounded-2xl px-4 py-2.5 text-sm text-primary">
            {error}
          </p>
        )}

        {tab === "orders" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {orderGroups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGroup(g.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      group === g.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "glass text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {g.label}{" "}
                    <span className="opacity-80">
                      ({groupCounts.get(g.id) ?? 0})
                    </span>
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="rounded-full"
                disabled={!filteredOrders.length}
                onClick={exportOrdersCsv}
              >
                <Download />
                Export CSV ({filteredOrders.length})
              </Button>
            </div>

            <div className="grid gap-2 sm:grid-cols-[1fr_150px_150px]">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                <Input
                  aria-label="Search orders"
                  placeholder="Search order #, customer, phone, address, or product..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
              <select
                aria-label="Filter by date"
                className={selectCls}
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as DateFilter)}
              >
                <option value="all">All time</option>
                <option value="today">Today</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
              <select
                aria-label="Sort orders"
                className={selectCls}
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="highest">Highest total</option>
              </select>
            </div>

            <div className="space-y-3">
              {filteredOrders.map((q) => (
                <OrderCard
                  key={q.id}
                  q={q}
                  stockByProductId={stockByProductId}
                  reload={load}
                  onOpenReceipt={(order) => setReceiptQuote(order)}
                />
              ))}
              {!loading && !filteredOrders.length && (
                <p className="glass rounded-3xl p-8 text-center text-sm text-muted-foreground">
                  {quotes.length === 0
                    ? "No orders yet. Once customers submit a quote request, it will appear here."
                    : "No orders match this filter."}
                </p>
              )}
            </div>
          </section>
        )}

        {tab === "inventory" && (
          <Products
            items={products}
            categories={categories}
            reload={load}
            stockFilter={stockFilter}
            onStockFilterChange={setStockFilter}
          />
        )}

        {tab === "messages" && (
          <section className="space-y-3">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                aria-label="Search messages"
                placeholder="Search customer messages..."
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            {filteredMessages.map((m) => (
              <article key={m.id} className="glass space-y-2 rounded-2xl p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{m.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.created_at ? date(m.created_at) : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Delete message from ${m.name}`}
                    onClick={() => deleteMessage(m.id)}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <p className="whitespace-pre-wrap">{m.message}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {safeTelHref(m.phone) && (
                    <Button asChild size="xs" variant="secondary" className="rounded-full">
                      <a href={safeTelHref(m.phone)!}>Call {m.phone}</a>
                    </Button>
                  )}
                  <Button
                    asChild
                    size="xs"
                    className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    <a
                      href={buildInquiryWhatsAppUrl(m.phone, m.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle />
                      WhatsApp Reply
                    </a>
                  </Button>
                  {safeMailtoHref(m.email) && (
                    <a
                      className="text-xs underline text-muted-foreground"
                      href={safeMailtoHref(m.email)!}
                    >
                      {m.email}
                    </a>
                  )}
                </div>
              </article>
            ))}
            {!loading && !filteredMessages.length && (
              <p className="glass rounded-3xl p-8 text-center text-sm text-muted-foreground">
                No customer messages.
              </p>
            )}
          </section>
        )}
      </div>

      <ReceiptModal
        quote={receiptQuote}
        onClose={() => setReceiptQuote(null)}
      />

      {receiptQuote && (
        <div className="hidden print:block print-receipt">
          <ReceiptSheet quote={receiptQuote} />
        </div>
      )}
    </>
  );
}
