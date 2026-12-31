"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { useTheme } from "next-themes";
import {
  ClipboardList,
  Home,
  Moon,
  Package,
  Phone,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
} from "lucide-react";
import { QuoteDrawer } from "./quote-drawer";
import { openQuote, useCart } from "@/lib/cart";

const desktopLinks = [
  ["/", "Home"],
  ["/products", "Products"],
  ["/contact", "Contact"],
] as const;

const mobileLinks = [
  ["/", "Home", Home],
  ["/products", "Products", Package],
  ["/quote", "Quote", ClipboardList],
  ["/account", "Account", User],
] as const;

function BrandMark() {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 font-bold tracking-tight text-foreground">
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-white shadow-sm">
        <Sparkles className="size-4.5" strokeWidth={2.2} />
      </span>
      <span className="whitespace-nowrap text-[15px] sm:text-base">
        R.N. Chemicals
      </span>
    </Link>
  );
}

export function Nav() {
  const path = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const count = useCart().length;
  const toggleTheme = () => setTheme(resolvedTheme === "dark" ? "light" : "dark");

  return (
    <>
      <QuoteDrawer />

      {/* Minimal Floating Liquid Glass Header */}
      <header className="sticky top-0 z-30 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6 sm:pt-4">
        <div className="glass-pill liquid-refract mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 rounded-full px-3 sm:px-4">
          {/* Desktop Left: concise navigation (no redundant search redirect button) */}
          <nav className="hidden items-center gap-1 text-sm md:flex lg:gap-1.5">
            {desktopLinks.map(([href, label]) => {
              const active = path === href || (href !== "/" && path.startsWith(href));
              return (
                <Link
                  key={href}
                  href={href}
                  className={`whitespace-nowrap rounded-full px-3 py-2 transition lg:px-4 ${
                    active
                      ? "glass-active font-bold"
                      : "font-normal text-foreground/85 hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
            <Link
              href="/admin"
              prefetch={false}
              className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-2 transition lg:px-4 ${
                path.startsWith("/admin")
                  ? "glass-active font-bold"
                  : "font-normal text-foreground/85 hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10"
              }`}
            >
              <ShieldCheck className="size-4" />
              Admin
            </Link>
          </nav>

          {/* Mobile Left / Desktop Center: Brand */}
          <div className="pl-1.5 md:pl-0">
            <BrandMark />
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle dark mode"
              onClick={toggleTheme}
              className="glass-chip grid size-10 place-items-center rounded-full transition hover:scale-105 active:scale-95"
            >
              <Moon className="size-4 dark:hidden" />
              <Sun className="hidden size-4 dark:block" />
            </button>

            <Link
              href="/admin"
              prefetch={false}
              className={`glass-chip inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold md:hidden ${
                path.startsWith("/admin") ? "glass-active font-bold" : ""
              }`}
            >
              <ShieldCheck className="size-4" />
              Admin
            </Link>

            <Link
              href="/account"
              className={`hidden h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold transition md:inline-flex ${
                path === "/account" ? "glass-active font-bold" : "glass-chip hover:opacity-90"
              }`}
            >
              <User className="size-4" />
              Account
            </Link>

            <a
              href="tel:+919414695652"
              className="glass-chip hidden h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold transition hover:opacity-90 lg:inline-flex"
            >
              <Phone className="size-4" />
              94146 95652
            </a>

            <button
              type="button"
              onClick={openQuote}
              className="hidden h-11 items-center gap-2.5 rounded-full bg-foreground pl-5 pr-2 text-sm font-bold text-background shadow-md transition hover:opacity-90 active:scale-95 md:inline-flex"
            >
              <span>Quote</span>
              <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-bold text-white tabular-nums">
                {count}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Floating Liquid Glass Bottom Dock */}
      <nav
        aria-label="Primary"
        className="glass-pill liquid-refract fixed inset-x-4 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 mx-auto grid max-w-sm grid-cols-4 rounded-full p-1.5 md:hidden"
      >
        {mobileLinks.map(([href, label, Icon]) => {
          const isQuote = href === "/quote";
          const active = !isQuote && (path === href || (href !== "/" && path.startsWith(href)));
          const content = (
            <>
              {active && (
                <motion.span
                  layoutId="mobile-tab"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  className="glass-active absolute inset-0 rounded-full"
                />
              )}
              <span className="relative flex flex-col items-center gap-0.5">
                <span className="relative">
                  <Icon className="size-5" strokeWidth={active ? 2.2 : 1.7} />
                  {isQuote && count > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-4 text-white tabular-nums">
                      {count}
                    </span>
                  )}
                </span>
                <span className="text-xs font-semibold leading-none">{label}</span>
              </span>
            </>
          );

          if (isQuote) {
            return (
              <button
                key={href}
                type="button"
                onClick={openQuote}
                className="relative flex flex-col items-center justify-center rounded-full py-2.5 text-foreground/85 transition active:scale-95"
              >
                {content}
              </button>
            );
          }

          return (
            <Link
              key={href}
              href={href}
              className={`relative flex flex-col items-center justify-center rounded-full py-2.5 transition ${
                active ? "text-[#11100e]" : "text-foreground/85"
              }`}
            >
              {content}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
