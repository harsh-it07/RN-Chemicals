import { HomeShowcase } from "@/components/home-showcase";
import { getProducts } from "@/lib/catalog";

export const revalidate = 60;

export default async function Home() {
  const all = await getProducts();
  const primary = all.filter((p) => p.price_list === "pratap_nagar");
  const pool = primary.length > 0 ? primary : all;

  const counts = new Map<string, number>();
  for (const p of pool) {
    counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  }
  const categories = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return <HomeShowcase totalCount={all.length} categories={categories} />;
}
