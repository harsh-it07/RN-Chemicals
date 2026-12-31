"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/supabase/auth";
import { connected, useUser } from "@/lib/use-user";
import { openQuote } from "@/lib/cart";
import { MyQuotes } from "./my-quotes";

const modes = { login: "Log in", signup: "Create account", link: "Email me a link" } as const;
const fields = [["full_name", "Your name"], ["business_name", "Business name"], ["phone", "Phone number"], ["address", "Delivery address"]] as const;
const card = "glass mx-auto max-w-md space-y-3 rounded-3xl p-6";

const errorMessages: Record<string, string> = {
  link: "That sign-in link did not work. Request a new one and open it in this browser.",
  forbidden: "You do not have admin access for that page.",
};

export function Account({
  initialError,
  initialNext,
}: {
  initialError?: string;
  initialNext?: string;
}) {
  const router = useRouter();
  const { user, ready } = useUser();
  const [mode, setMode] = useState<keyof typeof modes>("login");
  const [note, setNote] = useState(() => (initialError ? errorMessages[initialError] ?? "" : ""));
  const [busy, setBusy] = useState(false);
  const isAdminLogin = initialNext === "/admin" || Boolean(initialNext?.startsWith("/admin/"));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { email, password, ...data } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const rawNext = new URLSearchParams(location.search).get("next");
    const nextPath = safeNextPath(rawNext, "");
    const callbackUrl = new URL("/auth/callback", location.origin);
    if (nextPath) callbackUrl.searchParams.set("next", nextPath);
    const auth = createClient().auth, emailRedirectTo = callbackUrl.toString();
    setBusy(true); setNote("");
    const r = mode === "link" ? await auth.signInWithOtp({ email, options: { emailRedirectTo } })
      : mode === "signup" ? await auth.signUp({ email, password, options: { emailRedirectTo, data } })
      : await auth.signInWithPassword({ email, password });
    setBusy(false);
    if (r.error) {
      setNote(
        r.error.message === "Invalid login credentials"
          ? "No matching email/password found. If you haven't created this account yet, switch to Create account or add it in Supabase Authentication → Users."
          : r.error.message,
      );
    }
    else if (!r.data.session) setNote("Check your email and open the link in this browser.");
    else {
      if (rawNext === "quote") {
        router.refresh();
        openQuote();
      } else if (nextPath) {
        // Full navigation ensures fresh auth cookies reach proxy.ts and server guards.
        window.location.assign(nextPath);
      } else {
        router.refresh();
      }
    }
  }

  if (!connected) return <p className={card}>Login is not connected yet. Please call 94146 95652.</p>;
  if (!ready) return <p className={card}>Loading</p>;
  if (user) {
    const notice = initialError === "forbidden" ? errorMessages.forbidden : "";
    return <Profile id={user.id} email={user.email ?? ""} initialNote={notice} />;
  }
  return <div className={card}>
    <h1 className="text-2xl font-semibold tracking-tight">
      {isAdminLogin && mode === "login" ? "Admin log in" : modes[mode]}
    </h1>
    {isAdminLogin && (
      <p className="text-sm text-muted-foreground">
        Sign in with an admin account to open the Admin Dashboard.
      </p>
    )}
    <div className="flex flex-wrap gap-1">{(Object.keys(modes) as (keyof typeof modes)[]).map((m) =>
      <Button key={m} type="button" size="sm" variant={m === mode ? "default" : "ghost"} className="rounded-full" aria-pressed={m === mode} onClick={() => { setMode(m); setNote(""); }}>{modes[m]}</Button>)}</div>
    <form onSubmit={submit} className="space-y-3">
      {mode === "signup" && fields.map(([k, label]) => <Input key={k} name={k} aria-label={label} placeholder={label} required={k !== "business_name"} />)}
      <Input name="email" type="email" aria-label="Email" placeholder="Email" required />
      {mode !== "link" && <Input name="password" type="password" aria-label="Password" placeholder="Password" minLength={8} required />}
      <Button size="lg" className="w-full rounded-full" disabled={busy}>{busy ? "Please wait" : modes[mode]}</Button>
    </form>
    {mode === "signup" && (
      <p className="text-xs text-muted-foreground">
        New accounts start as customers. Promote an admin account in Supabase SQL Editor (`profiles.role = &apos;admin&apos;`).
      </p>
    )}
    <p role="status" className="text-sm">{note}</p>
  </div>;
}

function Profile({ id, email, initialNote = "" }: { id: string; email: string; initialNote?: string }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Record<string, string | null> | null>(null), [note, setNote] = useState(initialNote);
  useEffect(() => {
    createClient().from("profiles").select("full_name,business_name,phone,address,role").eq("id", id).single().then(({ data }) => setProfile(data ?? {}));
  }, [id]);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { error } = await createClient().from("profiles").update(Object.fromEntries(new FormData(e.currentTarget))).eq("id", id);
    setNote(error ? "Your details were not saved. Try again." : "Details saved.");
  }
  async function logout() {
    const { error } = await createClient().auth.signOut();
    if (error) return setNote("Could not log out. Try again.");
    router.refresh();
  }
  return <div className="space-y-6"><div className={card}>
    <h1 className="text-2xl font-semibold tracking-tight">Your account</h1>
    {profile?.role === "admin" && <Button asChild className="w-full rounded-full"><a href="/admin">Open admin panel</a></Button>}
    <p className="text-sm text-muted-foreground">{email}</p>
    {profile && <form onSubmit={save} className="space-y-3">
      {fields.map(([k, label]) => <Input key={k} name={k} aria-label={label} placeholder={label} defaultValue={profile[k] ?? ""} />)}
      <Button className="w-full rounded-full">Save details</Button>
    </form>}
    <p role="status" className="text-sm">{note}</p>
    <div className="flex gap-2"><Button variant="secondary" className="rounded-full" onClick={openQuote}>Open my quote</Button>
      <Button variant="ghost" className="rounded-full" onClick={logout}>Log out</Button></div>
  </div><div className="mx-auto max-w-2xl"><MyQuotes userId={id} /></div></div>;
}
