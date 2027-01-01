import { Catalog } from "@/components/catalog";
import { getProducts } from "@/lib/catalog";

export const revalidate = 60;

export default async function Page() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="canvas-title text-3xl font-semibold tracking-tight sm:text-4xl">
          Products
        </h1>
        <p className="canvas-subtitle mt-1 text-sm">
          Wholesale rates before GST. Add items to your quote to request bulk pricing.
        </p>
      </div>
      <Catalog products={await getProducts()} />
    </div>
  );
}
