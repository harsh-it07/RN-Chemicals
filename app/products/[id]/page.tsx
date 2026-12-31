import Link from "next/link";
import { notFound } from "next/navigation";
import { AddToQuote } from "@/components/add-to-quote";
import { Thumb } from "@/components/product-card";
import { getProducts, lists, money } from "@/lib/catalog";

export const revalidate = 60;
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = (await getProducts()).find((x) => x.id === Number(id));
  if (!p) notFound();
  const gst = (p.base_rate * p.gst_percent) / 100;
  const rows = [["Base rate", money(p.base_rate)], [`GST ${p.gst_percent}%`, money(gst)], [`Total per ${p.uom}`, money(p.base_rate + gst)]];
  return <div className="space-y-5">
    <Link href="/products" className="text-sm text-muted-foreground">Back to products</Link>
    <div className="grid gap-6 md:grid-cols-2">
      <Thumb p={p} className="glass aspect-square" />
      <div className="glass space-y-5 rounded-3xl p-6">
        <div><h1 className="text-3xl font-semibold tracking-tight">{p.name_en}</h1>{p.name_hi && <p lang="hi" className="mt-1 text-lg text-muted-foreground">{p.name_hi}</p>}</div>
        <p className="text-muted-foreground">{p.description ?? `Supplied per ${p.uom}. Call us for pack details.`}</p>
        <p className="text-sm">{p.category}, {lists[p.price_list as keyof typeof lists]}<br />HSN code: {p.hsn_code ?? "not listed yet"}</p>
        <dl className="divide-y">{rows.map(([k, v]) => <div key={k} className="flex justify-between py-2 last:text-lg last:font-semibold"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <AddToQuote id={p.id} />
      </div>
    </div>
  </div>;
}
