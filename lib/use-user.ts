"use client";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "./supabase/client";
import { url, key } from "./supabase/env";

export const connected = Boolean(url && key);
export function useUser() {
  const [user, setUser] = useState<User | null>(null), [ready, setReady] = useState(!connected);
  useEffect(() => {
    if (!connected) return;
    const { data } = createClient().auth.onAuthStateChange((_, session) => { setUser(session?.user ?? null); setReady(true); });
    return () => data.subscription.unsubscribe();
  }, []);
  return { user, ready };
}
