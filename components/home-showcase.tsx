"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Clock,
  Phone,
  Search,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { openQuote } from "@/lib/cart";
import {
  addRecentSearch,
  clearRecentSearches,
  useRecentSearches,
} from "@/lib/saved";
import { categoryStyle } from "./product-card";

type CategorySummary = { name: string; count: number };

const easeApple: [number, number, number, number] = [0.22, 1, 0.36, 1];

const slides = [
  {
    code: "RN-01",
    tag: "Wholesale",
    title: "Bulk Housekeeping Supplies",
    desc: "Direct Jaipur supply for hotels, hospitals, offices, and societies with GST billing.",
    cta: "/products",
    ctaLabel: "Browse catalog",
  },
  {
    code: "TASKI",
    tag: "Commercial",
    title: "Taski & Pro Chemicals",
    desc: "Concentrated R1–R9 cans with transparent Pratap Nagar & Sitapura rate lists.",
    cta: "/products?category=Taski",
    ctaLabel: "Explore Taski",
  },
  {
    code: "FAST",
    tag: "Dispatch",
    title: "Quote, Confirm & Dispatch",
    desc: "Build your quote list online, agree bulk rates on a call, and get GST receipts.",
    cta: "/products?category=Housekeeping%20Chemicals",
    ctaLabel: "View chemicals",
  },
] as const;

const quoteSteps = [
  {
    step: "01",
    title: "Build your quote",
    desc: "Add chemicals, Taski cans, tools, or disposables with quantities and target rates.",
  },
  {
    step: "02",
    title: "We review & price",
    desc: "Our team checks stock and shares finalized wholesale rates with GST breakdown.",
  },
  {
    step: "03",
    title: "Confirm & dispatch",
    desc: "Approve online or on a call and receive a GST receipt plus WhatsApp update.",
  },
] as const;

export function HomeShowcase({
  totalCount,
  categories,
}: {
  totalCount: number;
  categories: CategorySummary[];
}) {
  const router = useRouter();
  const recent = useRecentSearches();
  const [query, setQuery] = useState("");
  const [slideIdx, setSlideIdx] = useState(0);

  const activeSlide = slides[slideIdx] ?? slides[0];

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    const term = query.trim();
    if (!term) {
      router.push("/products");
      return;
    }
    addRecentSearch(term);
    router.push(`/products?q=${encodeURIComponent(term)}`);
  }

  return (
    <div className="space-y-16 sm:space-y-20">
      {/* Minimal Search Bar */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: easeApple }}
        className="space-y-3"
      >
        <form
          onSubmit={submitSearch}
          className="glass-pill liquid-refract mx-auto flex h-14 max-w-2xl items-center gap-3 rounded-full px-5"
        >
          <Search className="size-4.5 shrink-0 text-muted-foreground" />
          <input
            aria-label="Search for products, Taski, phenyl, mops..."
            placeholder="Search chemicals, Taski, mops, हिन्दी..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[14px] font-normal text-foreground outline-none placeholder:italic placeholder:text-muted-foreground"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" />
            </button>
          )}
        </form>

        {recent.length > 0 && (
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-2 px-1">
            <span className="canvas-subtitle inline-flex items-center gap-1.5 text-xs italic">
              <Clock className="size-3.5" /> Recent:
            </span>
            {recent.map((term) => (
              <Link
                key={term}
                href={`/products?q=${encodeURIComponent(term)}`}
                className="glass-pill rounded-full px-3.5 py-1 text-xs font-semibold transition hover:opacity-85"
              >
                {term}
              </Link>
            ))}
            <button
              type="button"
              onClick={clearRecentSearches}
              className="canvas-subtitle text-xs italic underline underline-offset-2 hover:opacity-80"
            >
              Clear
            </button>
          </div>
        )}
      </motion.section>

      {/* Clean Minimal Editorial Hero */}
      <section className="space-y-8">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.52, delay: 0.05, ease: easeApple }}
          className="space-y-3"
        >
          <h1 className="canvas-title text-4xl font-bold leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">
            Wholesale housekeeping
            <br />
            <span className="font-bold">&amp; chemical supplies</span>
          </h1>
          <p lang="hi" className="canvas-subtitle text-[14px] italic sm:text-base">
            साफ-सफाई का सामान थोक रेट पर — जयपुर में डायरेक्ट सप्लाई
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.65, delay: 0.1, ease: easeApple }}
          className="hero-stage liquid-refract overflow-hidden rounded-[2rem] border border-white/60 shadow-[0_30px_68px_-24px_rgb(12_8_5_/_0.52)] dark:border-white/15"
        >
          <div className="relative flex flex-col sm:block sm:aspect-[16/9] lg:aspect-[21/9]">
            <div className="relative aspect-[16/10] w-full overflow-hidden sm:absolute sm:inset-0 sm:aspect-auto">
              <motion.img
                initial={{ scale: 1.05 }}
                animate={{ scale: 1 }}
                transition={{ duration: 1.1, ease: easeApple }}
                src="/hero-supplies.jpg"
                alt="R.N. Chemicals commercial housekeeping dispenser jugs, spray bottle, microfiber cloth, and squeegee"
                className="absolute inset-0 size-full object-cover object-center dark:brightness-90"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 hidden bg-gradient-to-t from-black/14 via-transparent to-transparent sm:block"
              />
            </div>

            {/* Single Focused Liquid Glass Hero Card (stacked below image on phone, floating on desktop) */}
            <div className="glass-pill liquid-refract m-3 rounded-[1.5rem] p-5 sm:absolute sm:bottom-6 sm:left-6 sm:m-0 sm:w-96 sm:rounded-[1.75rem] sm:p-6">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeSlide.code}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25, ease: easeApple }}
                  className="flex items-end justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="glass-chip rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider">
                        {activeSlide.code}
                      </span>
                      <span className="text-xs italic text-muted-foreground">
                        {activeSlide.tag}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold leading-tight tracking-tight text-foreground sm:text-xl">
                      {activeSlide.title}
                    </h2>
                    <p className="text-[14px] font-normal italic leading-snug text-muted-foreground">
                      {activeSlide.desc}
                    </p>
                  </div>
                  <Link
                    href={activeSlide.cta}
                    aria-label={activeSlide.ctaLabel}
                    className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-white shadow-md transition hover:scale-105 active:scale-95"
                  >
                    <ArrowRight className="size-5" />
                  </Link>
                </motion.div>
              </AnimatePresence>

              <div className="mt-4 flex items-center gap-2">
                {slides.map((s, i) => (
                  <button
                    key={s.code}
                    type="button"
                    aria-label={`Show slide: ${s.title}`}
                    aria-pressed={i === slideIdx}
                    onClick={() => setSlideIdx(i)}
                    className={`h-2 rounded-full transition-all duration-300 ${
                      i === slideIdx
                        ? "w-8 bg-foreground"
                        : "w-2 bg-foreground/30 hover:bg-foreground/55"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Shop by Category — hidden on mobile for a simpler phone view */}
      {categories.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.5, ease: easeApple }}
          className="hidden space-y-6 sm:block"
        >
          <div className="space-y-1">
            <h2 className="canvas-title text-2xl font-bold tracking-tight sm:text-3xl">
              Shop by Category
            </h2>
            <p className="canvas-subtitle text-[14px] italic">
              Pick a category to explore live wholesale rates
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {categories.map((c) => {
              const { Icon } = categoryStyle(c.name);
              return (
                <Link
                  key={c.name}
                  href={`/products?category=${encodeURIComponent(c.name)}`}
                  className="glass liquid-refract liquid-hover group flex items-center gap-3.5 rounded-[1.5rem] p-4"
                >
                  <div className="relative z-[2] grid size-12 shrink-0 place-items-center rounded-2xl border border-black/5 bg-white/75 text-foreground transition duration-300 group-hover:scale-105 dark:border-white/15 dark:bg-white/10">
                    <Icon className="size-5" strokeWidth={1.7} />
                  </div>
                  <div className="relative z-[2] min-w-0">
                    <span className="block truncate text-[14px] font-bold leading-snug text-foreground">
                      {c.name}
                    </span>
                    <span className="mt-0.5 block text-xs italic text-muted-foreground tabular-nums">
                      {c.count} items
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Minimal Wholesale Banner */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.5, ease: easeApple }}
        className="glass liquid-refract liquid-hover rounded-[2rem] p-6 sm:p-9"
      >
        <div className="relative z-[2] flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Wholesale &amp; Bulk Orders
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Best Rates for Jaipur Businesses
            </h2>
            <p className="text-[14px] font-normal italic leading-relaxed text-muted-foreground">
              Negotiate bulk rates across Pratap Nagar &amp; Sitapura lists with full GST billing.
            </p>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="grid grid-cols-3 gap-2.5 sm:flex">
              {[
                ["GST", "Invoices"],
                [totalCount > 0 ? `${totalCount}+` : "250+", "Products"],
                ["Jaipur", "Dispatch"],
              ].map(([top, sub]) => (
                <div
                  key={sub}
                  className="glass-chip min-w-0 rounded-2xl px-3 py-2.5 text-center sm:min-w-[78px] sm:px-3.5"
                >
                  <p className="text-[14px] font-bold leading-tight text-foreground tabular-nums">
                    {top}
                  </p>
                  <p className="mt-0.5 text-[11px] italic text-muted-foreground">{sub}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:flex">
              <Button
                type="button"
                size="lg"
                className="w-full rounded-full sm:w-auto"
                onClick={openQuote}
              >
                Build Quote
              </Button>
              <Button
                asChild
                size="lg"
                variant="secondary"
                className="glass-chip w-full rounded-full border-0 sm:w-auto"
              >
                <a href="tel:+919414695652">
                  <Phone className="size-4" />
                  Call Now
                </a>
              </Button>
            </div>
          </div>
        </div>
      </motion.section>

      {/* How Ordering Works */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.5, ease: easeApple }}
        className="space-y-6"
      >
        <h2 className="canvas-title text-2xl font-bold tracking-tight sm:text-3xl">
          How ordering works
        </h2>
        <ol className="grid gap-5 md:grid-cols-3">
          {quoteSteps.map((item) => (
            <li
              key={item.step}
              className="glass liquid-refract liquid-hover flex gap-4 rounded-[1.75rem] p-6"
            >
              <span className="glass-active relative z-[2] grid size-11 shrink-0 place-items-center rounded-2xl text-[14px] font-bold tabular-nums">
                {item.step}
              </span>
              <div className="relative z-[2] space-y-1.5">
                <h3 className="text-[15px] font-bold tracking-tight text-foreground">
                  {item.title}
                </h3>
                <p className="text-[14px] font-normal leading-relaxed text-muted-foreground">
                  {item.desc}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="glass-pill flex flex-col items-start justify-between gap-2 rounded-3xl px-5 py-4 text-[14px] sm:flex-row sm:items-center sm:rounded-full sm:px-6">
          <span className="inline-flex items-center gap-2.5 font-normal italic text-foreground">
            <Truck className="size-4.5 text-primary" />
            Serving hotels, offices, hospitals &amp; societies across Jaipur
          </span>
          <a
            href="tel:+919414695652"
            className="font-bold text-foreground underline-offset-4 hover:underline tabular-nums"
          >
            +91 94146 95652
          </a>
        </div>
      </motion.section>
    </div>
  );
}
