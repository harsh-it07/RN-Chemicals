"use client";
import { useEffect, useState } from "react";

export type CartLine = { product_id: number; quantity: number; requested_rate?: number };
const KEY = "rn-quote";
export function readCart(): CartLine[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
}
export function addToQuote(product_id: number, quantity: number) {
  const cart = readCart(), line = cart.find((l) => l.product_id === product_id);
  if (line) line.quantity = Math.min(10000, line.quantity + quantity);
  else cart.push({ product_id, quantity });
  localStorage.setItem(KEY, JSON.stringify(cart));
  dispatchEvent(new Event("quote-cart"));
}

export function setCart(cart: CartLine[]) {
  localStorage.setItem(KEY, JSON.stringify(cart));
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
    return () => { removeEventListener("quote-cart", sync); removeEventListener("storage", sync); };
  }, []);
  return cart;
}
