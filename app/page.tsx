import Link from "next/link";
import { Button } from "@/components/ui/button";
import { HeroRates } from "@/components/hero-rates";
import { getProducts } from "@/lib/catalog";

export const revalidate = 60;
const steps = [["Build your quote", "Add the items and quantities you need."], ["We review it", "Our team checks stock and works out your rate."], ["Confirm on a call", "We agree the final rate and arrange delivery."]];

export default async function Home() {
  const products = (await getProducts()).filter((p) => p.price_list === "pratap_nagar");
  const cats = [...new Set(products.map((p) => p.category))];
  return <div className="space-y-20">
    <section className="relative grid items-center gap-10 md:grid-cols-[1.15fr_1fr] md:py-10">
      <div aria-hidden className="absolute -top-6 right-1/4 -z-10 size-72 rounded-full bg-primary/15 blur-3xl" />
      <div>
        <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight md:text-6xl">Premium Housekeeping &amp; Chemical Solutions in Jaipur</h1>
        <p lang="hi" className="mt-5 text-lg text-muted-foreground">साफ-सफाई का सामान थोक रेट पर</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg" className="rounded-full"><Link href="/products">Browse products</Link></Button>
          <Button asChild size="lg" variant="secondary" className="glass rounded-full"><a href="tel:+919414695652">Call 94146 95652</a></Button>
        </div>
      </div>
      <HeroRates products={products} />
    </section>
    {cats.length > 0 && <section>
      <h2 className="mb-5 text-2xl font-semibold tracking-tight">Shop by category</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{cats.map((c) =>
        <Link key={c} href={`/products?category=${encodeURIComponent(c)}`} className="glass rounded-3xl p-5 transition hover:scale-[1.02]">
          <h3 className="font-semibold tracking-tight">{c}</h3><p className="text-sm text-muted-foreground">{products.filter((p) => p.category === c).length} items</p></Link>)}</div>
    </section>}
    <section>
      <h2 className="mb-5 text-2xl font-semibold tracking-tight">How a quote works</h2>
      <ol className="glass grid gap-6 rounded-3xl p-7 md:grid-cols-3">{steps.map(([t, d], i) =>
        <li key={t}><h3 className="font-semibold">{i + 1}. {t}</h3><p className="text-sm text-muted-foreground">{d}</p></li>)}</ol>
    </section>
  </div>;
}
