"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addToQuote, openQuote } from "@/lib/cart";

export function AddToQuote({ id }: { id: number }) {
  const [qty, setQty] = useState(1), [added, setAdded] = useState(0);
  return <div>
    <div className="flex gap-3">
      <Input aria-label="Quantity" type="number" min={1} max={10000} value={qty} onChange={(e) => setQty(Math.min(10000, Math.max(1, Math.floor(+e.target.value) || 1)))} className="h-11 w-24 rounded-full text-center" />
      <Button size="lg" className="h-11 flex-1 rounded-full" onClick={() => { addToQuote(id, qty); setAdded(qty); openQuote(); }}>Add to Quote</Button>
    </div>
    <p role="status" className="mt-2 min-h-5 text-sm text-muted-foreground">{added ? `Added ${added} to your quote.` : ""}</p>
  </div>;
}
