import { redirect } from "next/navigation";
import { Account } from "@/components/account";
import { isAdminPath, safeNextPath } from "@/lib/supabase/auth";
import { getVerifiedUserWithRole } from "@/lib/supabase/authz";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string | string[];
    next?: string | string[];
    reason?: string | string[];
    mode?: string | string[];
  }>;
}) {
  const { error, next, reason, mode } = await searchParams;
  const initialError = Array.isArray(error) ? error[0] : error;
  const initialNext = Array.isArray(next) ? next[0] : next;
  const initialReason = Array.isArray(reason) ? reason[0] : reason;
  const initialMode = Array.isArray(mode) ? mode[0] : mode;
  const nextPath = safeNextPath(initialNext, "");

  if (!initialError && !initialReason && !initialMode && isAdminPath(nextPath)) {
    const authUser = await getVerifiedUserWithRole();
    if (authUser?.role === "admin") redirect(nextPath);
  }

  return (
    <Account
      initialError={initialError}
      initialNext={initialNext}
      initialMode={initialMode}
    />
  );
}
