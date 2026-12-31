import { Catalog } from "@/components/catalog";
import { getProducts } from "@/lib/catalog";

export const revalidate = 60;
export default async function Page() {
  return <><h1 className="mb-5 text-4xl font-semibold tracking-tight">Products</h1><Catalog products={await getProducts()} /></>;
}
