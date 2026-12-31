"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { useTheme } from "next-themes";
import { Home, Package, ClipboardList, Phone, User, ShieldCheck, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuoteDrawer } from "./quote-drawer";
import { openQuote, useCart } from "@/lib/cart";

const links = [["/", "Home", Home], ["/products", "Products", Package], ["/quote", "Quote", ClipboardList], ["/contact", "Contact", Phone], ["/account", "Account", User]] as const;

export function Nav() {
  const path = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const count = useCart().length;
  return <>
    <QuoteDrawer />
    <header className="glass sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
        <Link href="/" className="font-semibold tracking-tight">R.N. Chemicals</Link>
        <nav className="hidden items-center gap-7 text-sm md:flex">{links.map(([href, label]) => href === "/quote" ?
          <button key={href} onClick={openQuote} className="text-muted-foreground">{label}{count ? ` (${count})` : ""}</button> :
          <Link key={href} href={href} className={path === href ? "font-semibold text-primary" : "text-muted-foreground"}>{label}</Link>)}
          <Link href="/admin" prefetch={false} className={`inline-flex items-center gap-1 ${path.startsWith("/admin") ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <ShieldCheck className="size-4" />Admin
          </Link></nav>
        <div className="flex items-center gap-1">
          <Button asChild variant={path.startsWith("/admin") ? "default" : "ghost"} size="sm" className="rounded-full md:hidden">
            <Link href="/admin" prefetch={false}><ShieldCheck className="size-4" />Admin</Link>
          </Button>
          <Button variant="ghost" size="icon" aria-label="Toggle dark mode" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
            <Moon className="dark:hidden" /><Sun className="hidden dark:block" /></Button>
        </div>
      </div>
    </header>
    <nav className="glass fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 grid grid-cols-5 rounded-3xl p-1.5 md:hidden">
      {links.map(([href, label, Icon]) => href === "/quote" ?
        <button key={href} onClick={openQuote} className="flex flex-col items-center gap-1 py-2 text-[11px] text-muted-foreground"><Icon className="size-5" />{label}{count ? ` (${count})` : ""}</button> :
        <Link key={href} href={href} className={`relative flex flex-col items-center gap-1 py-2 text-[11px] ${path === href ? "text-primary" : "text-muted-foreground"}`}>
          {path === href && <motion.span layoutId="tab" className="absolute inset-0 rounded-2xl bg-muted" />}
          <Icon className="size-5" />{label}
        </Link>)}
    </nav>
  </>;
}
