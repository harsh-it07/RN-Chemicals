"use client";
import { useEffect, useState } from "react";
import {
  isValidProductId,
  MAX_CART_ITEMS,
  MAX_ORDER_QTY,
  parsePositiveOrderQty,
  parseUnitRate,
  sanitizeCartLines,
  type RawCartLine,
} from "./quantities";

export type CartLine = RawCartLine;
const KEY = "rn-quote";

export function readCart(): CartLine[] {
  try {
    return sanitizeCartLines(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function addToQuote(
  product_id: number,
  quantity: number,
  requested_rate?: number,
): boolean {
  if (!isValidProductId(product_id)) return false;
  const safeQty = parsePositiveOrderQty(quantity);
  if (safeQty === null) return false;
  const safeRate =
    requested_rate === undefined ? null : parseUnitRate(requested_rate);
  if (requested_rate !== undefined && safeRate === null) return false;

  const cart = readCart();
  const line = cart.find((l) => l.product_id === product_id);
  if (line) {
    line.quantity = Math.min(MAX_ORDER_QTY, line.quantity + safeQty);
    if (safeRate !== null) line.requested_rate = safeRate;
  } else {
    if (cart.length >= MAX_CART_ITEMS) return false;
    cart.push(
      safeRate !== null
        ? { product_id, quantity: safeQty, requested_rate: safeRate }
        : { product_id, quantity: safeQty },
    );
  }
  localStorage.setItem(KEY, JSON.stringify(cart));
  dispatchEvent(new Event("quote-cart"));
  return true;
}

export function setCart(cart: CartLine[]) {
  localStorage.setItem(KEY, JSON.stringify(sanitizeCartLines(cart)));
  dispatchEvent(new Event("quote-cart"));
}

export const openQuote = () => dispatchEvent(new Event("quote-open"));

export function useCart() {
  const [cart, set] = useState<CartLine[]>([]);
  useEffect(() => {
    const sync = () => set(readCart());
    sync();
    addEventListener("quote-cart", sync);
    addEventListener("storage", sync);
    return () => {
      removeEventListener("quote-cart", sync);
      removeEventListener("storage", sync);
    };
  }, []);
  return cart;
}
