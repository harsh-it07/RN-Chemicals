export const MIN_ORDER_QTY = 1;
export const MAX_ORDER_QTY = 10000;
export const MAX_CART_ITEMS = 100;
export const MIN_STOCK_QTY = 0;
export const MAX_STOCK_QTY = 1000000;
export const MAX_UNIT_RATE = 99999999.99;

export type RawCartLine = {
  product_id: number;
  quantity: number;
  requested_rate?: number;
};

export function isValidProductId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1
  );
}

/**
 * Strictly parses a positive whole-number purchase quantity within [1, 10000].
 * Returns null for zero, negatives, decimals, strings with trailing junk, NaN, Infinity, or out-of-range values.
 */
export function parsePositiveOrderQty(value: unknown): number | null {
  let num: number;
  if (typeof value === "number") {
    num = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[1-9][0-9]*$/.test(trimmed) || trimmed.length > 5) return null;
    num = Number(trimmed);
  } else {
    return null;
  }
  if (!Number.isSafeInteger(num) || num < MIN_ORDER_QTY || num > MAX_ORDER_QTY) {
    return null;
  }
  return num;
}

/**
 * UI stepper helper that clamps interactive controls to [1, 10000] whole numbers.
 */
export function clampOrderQty(value: number): number {
  if (!Number.isFinite(value)) return MIN_ORDER_QTY;
  return Math.min(MAX_ORDER_QTY, Math.max(MIN_ORDER_QTY, Math.trunc(value) || MIN_ORDER_QTY));
}

/**
 * Strictly parses an inventory stock quantity:
 * - blank/null/undefined => { ok: true, value: null } (untracked)
 * - non-negative integer in [0, 1000000] => { ok: true, value: n }
 * - anything else (negative, decimal, overflow, NaN, text) => { ok: false, error }
 */
export function parseStockQty(
  value: unknown,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === null || value === undefined) return { ok: true, value: null };
  let num: number;
  if (typeof value === "number") {
    num = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return { ok: true, value: null };
    if (!/^(?:0|[1-9][0-9]*)$/.test(trimmed) || trimmed.length > 7) {
      return {
        ok: false,
        error: `Stock must be a whole number between ${MIN_STOCK_QTY} and ${MAX_STOCK_QTY.toLocaleString("en-IN")}.`,
      };
    }
    num = Number(trimmed);
  } else {
    return { ok: false, error: "Stock must be a whole number." };
  }
  if (!Number.isSafeInteger(num) || num < MIN_STOCK_QTY || num > MAX_STOCK_QTY) {
    return {
      ok: false,
      error: `Stock must be a whole number between ${MIN_STOCK_QTY} and ${MAX_STOCK_QTY.toLocaleString("en-IN")}.`,
    };
  }
  return { ok: true, value: num };
}

/**
 * Strictly parses a finite positive monetary unit rate rounded to 2 decimals.
 */
export function parseUnitRate(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  let num: number;
  if (typeof value === "number") {
    num = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    num = Number(trimmed);
  } else {
    return null;
  }
  if (!Number.isFinite(num) || num <= 0 || num > MAX_UNIT_RATE) return null;
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  return rounded > 0 && rounded <= MAX_UNIT_RATE ? rounded : null;
}

/**
 * Filters untrusted cart payloads (e.g. localStorage) into deduplicated, bounded, valid lines.
 */
export function sanitizeCartLines(raw: unknown): RawCartLine[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: RawCartLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (!isValidProductId(item.product_id) || seen.has(item.product_id)) continue;
    if (typeof item.quantity !== "number") continue;
    const qty = parsePositiveOrderQty(item.quantity);
    if (qty === null) continue;
    const rate =
      typeof item.requested_rate === "number"
        ? parseUnitRate(item.requested_rate)
        : null;
    seen.add(item.product_id);
    out.push(
      rate !== null
        ? { product_id: item.product_id, quantity: qty, requested_rate: rate }
        : { product_id: item.product_id, quantity: qty },
    );
    if (out.length >= MAX_CART_ITEMS) break;
  }
  return out;
}
