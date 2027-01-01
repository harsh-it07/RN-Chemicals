import { createHash, randomUUID } from "node:crypto";

export const R2_ALLOWED_PREFIXES = ["products/", "bills/", "files/"] as const;
export type R2Prefix = (typeof R2_ALLOWED_PREFIXES)[number];

const ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;
const BUCKET_NAME_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const OBJECT_KEY_BODY_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const ALLOWED_IMAGE_EXTS = new Set(["jpg", "png", "webp"]);

export type BillKeySnapshot = {
  id: number;
  status: string;
  total_amount: number;
  business_name: string | null;
  delivery_address: string;
  phone: string;
  customer_note: string | null;
  contactEmail?: string;
  items: Array<{
    id: number;
    product_id?: number | null;
    name_en: string;
    uom: string;
    base_rate: number;
    gst_percent: number;
    quantity: number;
    requested_rate: number | null;
    final_negotiated_rate: number | null;
  }>;
};

export function validateR2AccountId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return ACCOUNT_ID_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

export function validateR2BucketName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return BUCKET_NAME_RE.test(trimmed) ? trimmed : null;
}

export function buildR2Endpoint(accountId: string): string {
  const valid = validateR2AccountId(accountId);
  if (!valid) {
    throw new Error("Invalid Cloudflare R2 account ID.");
  }
  return `https://${valid}.r2.cloudflarestorage.com`;
}

export function parseR2PublicBaseUrl(
  raw: unknown,
): { origin: string; href: string } | null {
  if (typeof raw !== "string") return null;
  if (/[\u0000-\u001f\u007f\\\s]/.test(raw)) return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed.length > 300) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.search || parsed.hash) return null;
    if (!parsed.hostname) return null;
    return {
      origin: parsed.origin,
      href: `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`,
    };
  } catch {
    return null;
  }
}

export function validateR2ObjectKey(
  rawKey: unknown,
  allowedPrefix: R2Prefix,
): string | null {
  if (typeof rawKey !== "string") return null;
  if (rawKey.length === 0 || rawKey.length > 200) return null;
  if (/[\u0000-\u001f\u007f\\\s?#]/.test(rawKey)) return null;
  if (!rawKey.startsWith(allowedPrefix)) return null;
  const rest = rawKey.slice(allowedPrefix.length);
  if (!rest || !OBJECT_KEY_BODY_RE.test(rest)) return null;
  if (rest.includes("..") || rest.includes("//") || rest.endsWith("/")) return null;
  return rawKey;
}

export function buildProductImageObjectKey(ext: string): string {
  const cleanExt = ext.toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(cleanExt)) {
    throw new Error("Unsupported product image extension.");
  }
  return `products/${randomUUID()}.${cleanExt}`;
}

export function buildR2PublicUrl(baseUrl: string, objectKey: string): string {
  const parsedBase = parseR2PublicBaseUrl(baseUrl);
  if (!parsedBase) {
    throw new Error("Invalid R2 public base URL.");
  }
  const validKey = validateR2ObjectKey(objectKey, "products/");
  if (!validKey) {
    throw new Error("Invalid R2 product image key.");
  }
  return `${parsedBase.href}/${validKey}`;
}

export function buildBillObjectKey(snapshot: BillKeySnapshot): string {
  if (!Number.isSafeInteger(snapshot.id) || snapshot.id <= 0) {
    throw new Error("Invalid quote ID for bill object key.");
  }
  const canonicalItems = [...snapshot.items]
    .sort((a, b) => a.id - b.id)
    .map((item) => ({
      id: item.id,
      product_id: item.product_id ?? null,
      name_en: item.name_en,
      uom: item.uom,
      base_rate: Number(item.base_rate),
      gst_percent: Number(item.gst_percent),
      quantity: Number(item.quantity),
      requested_rate: item.requested_rate === null ? null : Number(item.requested_rate),
      final_negotiated_rate:
        item.final_negotiated_rate === null ? null : Number(item.final_negotiated_rate),
    }));

  const payload = JSON.stringify({
    v: 1,
    id: snapshot.id,
    status: snapshot.status,
    total_amount: Number(snapshot.total_amount),
    business_name: snapshot.business_name ?? "",
    delivery_address: snapshot.delivery_address,
    phone: snapshot.phone,
    customer_note: snapshot.customer_note ?? "",
    contactEmail: snapshot.contactEmail ?? "",
    items: canonicalItems,
  });

  const digest = createHash("sha256").update(payload).digest("hex").slice(0, 16);
  return `bills/quote-${snapshot.id}-${digest}.pdf`;
}
