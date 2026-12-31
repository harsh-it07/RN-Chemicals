import { redirect } from "next/navigation";
import { createClient } from "./server";
import { key, url } from "./env";

export type AuthUserContext = {
  id: string;
  email: string | null;
  role: "user" | "admin";
};

// Fail-closed server-side identity + role lookup (never trusts cookies alone or user_metadata).
export async function getVerifiedUserWithRole(): Promise<AuthUserContext | null> {
  if (!url || !key) return null;

  const db = await createClient();
  const {
    data: { user },
    error: userError,
  } = await db.auth.getUser();
  if (userError || !user) return null;

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) return null;
  const role = profile.role === "admin" ? "admin" : "user";
  return { id: user.id, email: user.email ?? null, role };
}

// Server Component / Action guard: denies unauthenticated or non-admin users by default.
export async function requireAdmin(nextPath = "/admin"): Promise<AuthUserContext> {
  if (!url || !key) redirect("/account");

  const db = await createClient();
  const {
    data: { user },
    error: userError,
  } = await db.auth.getUser();
  if (userError || !user) {
    redirect(`/account?next=${encodeURIComponent(nextPath)}`);
  }

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.role !== "admin") {
    redirect("/account?error=forbidden");
  }

  // If this admin has enrolled TOTP 2FA (nextLevel = aal2), enforce verified MFA before granting /admin.
  const { data: aal, error: aalError } =
    await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2")) {
    redirect(`/account?error=mfa&next=${encodeURIComponent(nextPath)}`);
  }

  return { id: user.id, email: user.email ?? null, role: "admin" };
}
