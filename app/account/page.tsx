import { redirect } from "next/navigation";
import { Account } from "@/components/account";
import { safeNextPath } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { key, url } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string | string[];
    next?: string | string[];
    reason?: string | string[];
  }>;
}) {
  const { error, next, reason } = await searchParams;
  const initialError = Array.isArray(error) ? error[0] : error;
  const initialNext = Array.isArray(next) ? next[0] : next;
  const initialReason = Array.isArray(reason) ? reason[0] : reason;
  const nextPath = safeNextPath(initialNext, "");

  if (
    !initialError &&
    !initialReason &&
    (nextPath === "/admin" || nextPath.startsWith("/admin/")) &&
    url &&
    key
  ) {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (user) {
      const { data } = await db
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (data?.role === "admin") redirect(nextPath);
    }
  }

  return <Account initialError={initialError} initialNext={initialNext} />;
}
