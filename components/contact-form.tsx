"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { url, key } from "@/lib/supabase/env";

export function ContactForm() {
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, d = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (d.website) return; // bot trap
    setBusy(true);
    const failed = !url || !key || (await createClient().from("contact_messages").insert({ name: d.name, phone: d.phone, email: d.email || null, message: d.message })).error;
    setBusy(false);
    setNote(failed ? "Your message was not sent. Please call us on 94146 95652." : "Message sent. We will call you back.");
    if (!failed) form.reset();
  }
  return <form onSubmit={send} className="glass space-y-3 rounded-3xl p-6">
    <h2 className="text-xl font-semibold tracking-tight">Send a message</h2>
    <Input name="name" aria-label="Name" placeholder="Name" maxLength={100} required />
    <Input name="phone" aria-label="Phone" placeholder="Phone number" type="tel" pattern="[0-9+ \-]{10,15}" required />
    <Input name="email" aria-label="Email" placeholder="Email (optional)" type="email" maxLength={200} />
    <Textarea name="message" aria-label="Message" placeholder="What do you need, and how much?" maxLength={2000} rows={4} required />
    <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
    <Button disabled={busy} className="w-full rounded-full">{busy ? "Sending" : "Send message"}</Button>
    <p role="status" className="text-sm">{note}</p>
  </form>;
}
