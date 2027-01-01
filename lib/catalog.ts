import { createClient } from "@supabase/supabase-js";
import { url, key } from "./supabase/env";

export type Product = { id: number; category_id: number; category: string; name_en: string; name_hi: string | null; description: string | null; uom: string; hsn_code: string | null; base_rate: number; gst_percent: number; price_list: string; image_url: string | null };
export const money = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const lists = { pratap_nagar: "Pratap Nagar rates", sitapura: "Sitapura rates" } as const;

export async function getProducts(): Promise<Product[]> {
  if (!url || !key) return [];
  const db = createClient(url, key, { auth: { persistSession: false } });
  const [p, c] = await Promise.all([
    db
      .from("products")
      .select(
        "id,category_id,name_en,name_hi,description,uom,hsn_code,base_rate,gst_percent,price_list,image_url",
      )
      .eq("is_active", true)
      .order("name_en"),
    db.from("categories").select("id,name"),
  ]);
  if (p.error || c.error) { console.error(p.error ?? c.error); return []; }
  const names = new Map(c.data.map((x) => [x.id, x.name as string]));
  return p.data.map((x) => ({ ...x, category: names.get(x.category_id) ?? "Other" }));
}
