"use client";
import { useEffect, useState } from "react";

const SAVED_KEY = "rn-saved";
const RECENT_KEY = "rn-recent-searches";

function readIds(): number[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is number => typeof x === "number") : [];
  } catch {
    return [];
  }
}

export function toggleSaved(productId: number): number[] {
  const current = readIds();
  const next = current.includes(productId)
    ? current.filter((id) => id !== productId)
    : [...current, productId];
  localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  dispatchEvent(new Event("rn-saved-change"));
  return next;
}

export function useSaved() {
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    const sync = () => setIds(readIds());
    sync();
    addEventListener("rn-saved-change", sync);
    addEventListener("storage", sync);
    return () => {
      removeEventListener("rn-saved-change", sync);
      removeEventListener("storage", sync);
    };
  }, []);
  return ids;
}

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function addRecentSearch(term: string) {
  const clean = term.trim();
  if (clean.length < 2) return;
  const next = [clean, ...readRecent().filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  dispatchEvent(new Event("rn-recent-change"));
}

export function clearRecentSearches() {
  localStorage.removeItem(RECENT_KEY);
  dispatchEvent(new Event("rn-recent-change"));
}

export function useRecentSearches() {
  const [items, setItems] = useState<string[]>([]);
  useEffect(() => {
    const sync = () => setItems(readRecent());
    sync();
    addEventListener("rn-recent-change", sync);
    addEventListener("storage", sync);
    return () => {
      removeEventListener("rn-recent-change", sync);
      removeEventListener("storage", sync);
    };
  }, []);
  return items;
}
