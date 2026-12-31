"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/supabase/auth";
import { connected, useUser } from "@/lib/use-user";
import { openQuote } from "@/lib/cart";
import { MyQuotes } from "./my-quotes";

const modes = {
  login: "Log in",
  signup: "Create account",
  link: "Email link",
  forgot: "Forgot password",
} as const;

const fields = [
  ["full_name", "Your name", 120],
  ["business_name", "Business name", 200],
  ["phone", "Phone number", 20],
  ["address", "Delivery address", 500],
] as const;

const card = "glass mx-auto max-w-md space-y-3 rounded-3xl p-6";

const errorMessages: Record<string, string> = {
  link: "That sign-in or recovery link is invalid or has expired. Request a new one and open it in this browser.",
  forbidden: "You do not have admin access for that page.",
  mfa: "Enter the 6-digit code from your authenticator app to continue.",
};

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts. Please wait a few minutes before trying again.";
  }
  if (lower.includes("invalid login credentials")) {
    return "Invalid email or password.";
  }
  return message;
}

export function Account({
  initialError,
  initialNext,
  initialMode,
}: {
  initialError?: string;
  initialNext?: string;
  initialMode?: string;
}) {
  const router = useRouter();
  const { user, ready } = useUser();
  const [mode, setMode] = useState<keyof typeof modes>("login");
  const [note, setNote] = useState(() =>
    initialError ? errorMessages[initialError] ?? "" : "",
  );
  const [busy, setBusy] = useState(false);
  const isAdminLogin =
    initialNext === "/admin" || Boolean(initialNext?.startsWith("/admin/"));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const rawNext = new URLSearchParams(location.search).get("next");
    const nextPath = safeNextPath(rawNext, "");
    const callbackUrl = new URL("/auth/callback", location.origin);
    if (nextPath) callbackUrl.searchParams.set("next", nextPath);

    const auth = createClient().auth;
    const emailRedirectTo = callbackUrl.toString();

    setBusy(true);
    setNote("");

    if (mode === "forgot") {
      const resetCallback = new URL("/auth/callback", location.origin);
      resetCallback.searchParams.set("next", "/account?mode=reset");
      const { error } = await auth.resetPasswordForEmail(email, {
        redirectTo: resetCallback.toString(),
      });
      setBusy(false);
      if (error && error.message.toLowerCase().includes("rate limit")) {
        return setNote(friendlyAuthError(error.message));
      }
      // Generic response prevents email enumeration.
      return setNote(
        "If an account exists for that email, we sent a single-use password reset link.",
      );
    }

    if (mode === "link") {
      const { error } = await auth.signInWithOtp({
        email,
        options: { emailRedirectTo },
      });
      setBusy(false);
      if (error && error.message.toLowerCase().includes("rate limit")) {
        return setNote(friendlyAuthError(error.message));
      }
      // Generic response prevents email enumeration.
      return setNote(
        "If eligible, a single-use sign-in link has been sent. Open it in this browser before it expires.",
      );
    }

    if (mode === "signup") {
      // Explicitly allowlist editable signup metadata fields (never forward raw FormData or roles).
      const metadata = {
        full_name: String(formData.get("full_name") ?? "").trim().slice(0, 120) || null,
        business_name:
          String(formData.get("business_name") ?? "").trim().slice(0, 200) || null,
        phone: String(formData.get("phone") ?? "").trim().slice(0, 20) || null,
        address: String(formData.get("address") ?? "").trim().slice(0, 500) || null,
      };
      const { data, error } = await auth.signUp({
        email,
        password,
        options: { emailRedirectTo, data: metadata },
      });
      setBusy(false);
      if (error) return setNote(friendlyAuthError(error.message));
      if (!data.session) {
        return setNote(
          "Check your email to confirm your account using the link sent to you.",
        );
      }
    } else {
      const { data, error } = await auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return setNote(friendlyAuthError(error.message));
      if (!data.session) {
        return setNote("Check your email and open the link in this browser.");
      }

      // If this user has TOTP 2FA enabled, stay on /account to verify the 6-digit code first.
      const { data: aal } = await auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
        router.refresh();
        return;
      }
    }

    if (rawNext === "quote") {
      router.refresh();
      openQuote();
    } else if (nextPath) {
      window.location.assign(nextPath);
    } else {
      router.refresh();
    }
  }

  if (!connected) {
    return (
      <p className={card}>
        Login is not connected yet. Please call 94146 95652.
      </p>
    );
  }
  if (!ready) return <p className={card}>Loading</p>;
  if (user) {
    const notice =
      initialError === "forbidden"
        ? errorMessages.forbidden
        : initialError === "mfa"
          ? errorMessages.mfa
          : "";
    return (
      <Profile
        id={user.id}
        email={user.email ?? ""}
        initialNote={notice}
        initialMode={initialMode}
        initialNext={initialNext}
      />
    );
  }

  return (
    <div className={card}>
      <h1 className="text-2xl font-semibold tracking-tight">
        {isAdminLogin && mode === "login" ? "Admin log in" : modes[mode]}
      </h1>
      {isAdminLogin && (
        <p className="text-sm text-muted-foreground">
          Sign in with an admin account to open the Admin Dashboard.
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        {(Object.keys(modes) as (keyof typeof modes)[]).map((m) => (
          <Button
            key={m}
            type="button"
            size="sm"
            variant={m === mode ? "default" : "ghost"}
            className="rounded-full"
            aria-pressed={m === mode}
            onClick={() => {
              setMode(m);
              setNote("");
            }}
          >
            {modes[m]}
          </Button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-3">
        {mode === "signup" &&
          fields.map(([k, label, maxLen]) => (
            <Input
              key={k}
              name={k}
              aria-label={label}
              placeholder={label}
              maxLength={maxLen}
              required={k !== "business_name"}
            />
          ))}
        <Input
          name="email"
          type="email"
          aria-label="Email"
          placeholder="Email"
          autoComplete="email"
          required
        />
        {(mode === "login" || mode === "signup") && (
          <Input
            name="password"
            type="password"
            aria-label="Password"
            placeholder="Password (min. 8 characters)"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={8}
            required
          />
        )}
        <Button size="lg" className="w-full rounded-full" disabled={busy}>
          {busy ? "Please wait" : modes[mode]}
        </Button>
      </form>
      {mode === "signup" && (
        <p className="text-xs text-muted-foreground">
          New accounts start as standard customer accounts.
        </p>
      )}
      <p role="status" className="text-sm">
        {note}
      </p>
    </div>
  );
}

type MfaFactor = {
  id: string;
  factor_type: string;
  status: string;
  friendly_name?: string;
};

function Profile({
  id,
  email,
  initialNote = "",
  initialMode,
  initialNext,
}: {
  id: string;
  email: string;
  initialNote?: string;
  initialMode?: string;
  initialNext?: string;
}) {
  const [profile, setProfile] = useState<Record<string, string | null> | null>(
    null,
  );
  const [note, setNote] = useState(initialNote);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  const [factors, setFactors] = useState<MfaFactor[]>([]);
  const [aal, setAal] = useState<{
    currentLevel: string | null;
    nextLevel: string | null;
  } | null>(null);
  const [enrollData, setEnrollData] = useState<{
    id: string;
    qr: string;
    secret: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const db = createClient();
    Promise.all([
      db
        .from("profiles")
        .select("full_name,business_name,phone,address,role")
        .eq("id", id)
        .single(),
      db.auth.mfa.listFactors(),
      db.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]).then(([profRes, factorRes, aalRes]) => {
      if (!active) return;
      if (profRes.error) {
        setNote("Could not load your profile details. Please refresh.");
        setProfile({});
      } else {
        setProfile(profRes.data ?? {});
      }
      if (factorRes.data?.totp) {
        setFactors(factorRes.data.totp as MfaFactor[]);
      }
      if (aalRes.data) {
        setAal({
          currentLevel: aalRes.data.currentLevel,
          nextLevel: aalRes.data.nextLevel,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [id]);

  async function refreshMfa() {
    const auth = createClient().auth;
    const [factorRes, aalRes] = await Promise.all([
      auth.mfa.listFactors(),
      auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (factorRes.data?.totp) setFactors(factorRes.data.totp as MfaFactor[]);
    if (aalRes.data) {
      setAal({
        currentLevel: aalRes.data.currentLevel,
        nextLevel: aalRes.data.nextLevel,
      });
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    // Explicitly allowlist editable profile fields (defense-in-depth against mass assignment).
    const payload = {
      full_name: String(formData.get("full_name") ?? "").trim().slice(0, 120) || null,
      business_name:
        String(formData.get("business_name") ?? "").trim().slice(0, 200) || null,
      phone: String(formData.get("phone") ?? "").trim().slice(0, 20) || null,
      address: String(formData.get("address") ?? "").trim().slice(0, 500) || null,
    };
    const { error } = await createClient()
      .from("profiles")
      .update(payload)
      .eq("id", id);
    setNote(error ? "Your details were not saved. Try again." : "Details saved.");
  }

  async function updatePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      return setNote("Password must be at least 8 characters.");
    }
    if (newPassword !== confirmPassword) {
      return setNote("Passwords do not match.");
    }
    setPwBusy(true);
    setNote("");
    const { error } = await createClient().auth.updateUser({
      password: newPassword,
    });
    setPwBusy(false);
    if (error) return setNote(friendlyAuthError(error.message));
    setNewPassword("");
    setConfirmPassword("");
    setNote("Password updated successfully.");
  }

  async function startEnrollTotp() {
    setMfaBusy(true);
    setNote("");
    const { data, error } = await createClient().auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "RN Chemicals Authenticator",
    });
    setMfaBusy(false);
    if (error || !data) {
      return setNote(error ? friendlyAuthError(error.message) : "Could not start 2FA setup.");
    }
    setEnrollData({
      id: data.id,
      qr: data.totp.qr_code,
      secret: data.totp.secret,
    });
    setTotpCode("");
  }

  async function verifyTotp(factorId: string, redirectAfter = false) {
    const code = totpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      return setNote("Enter the 6-digit code from your authenticator app.");
    }
    setMfaBusy(true);
    setNote("");
    const { error } = await createClient().auth.mfa.challengeAndVerify({
      factorId,
      code,
    });
    setMfaBusy(false);
    if (error) return setNote(friendlyAuthError(error.message));
    setEnrollData(null);
    setTotpCode("");
    await refreshMfa();
    setNote("Two-factor authentication verified.");
    if (redirectAfter) {
      const target = safeNextPath(initialNext, "/admin");
      window.location.assign(target);
    }
  }

  async function removeTotp(factorId: string) {
    if (!confirm("Disable two-factor authentication on this account?")) return;
    setMfaBusy(true);
    const { error } = await createClient().auth.mfa.unenroll({ factorId });
    setMfaBusy(false);
    if (error) return setNote(friendlyAuthError(error.message));
    await refreshMfa();
    setNote("Two-factor authentication disabled.");
  }

  async function logout() {
    const { error } = await createClient().auth.signOut();
    if (error) return setNote("Could not log out. Try again.");
    // Full navigation clears any cached user-specific React state.
    window.location.assign("/account");
  }

  const verifiedFactors = factors.filter((f) => f.status === "verified");
  const needsMfaStepUp =
    aal?.nextLevel === "aal2" &&
    aal.currentLevel !== "aal2" &&
    verifiedFactors.length > 0;

  return (
    <div className="space-y-6">
      <div className={card}>
        <h1 className="text-2xl font-semibold tracking-tight">Your account</h1>
        {profile?.role === "admin" && !needsMfaStepUp && (
          <Button asChild className="w-full rounded-full">
            <a href="/admin">Open admin panel</a>
          </Button>
        )}
        <p className="text-sm text-muted-foreground">{email}</p>

        {needsMfaStepUp && (
          <div className="space-y-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm">
            <p className="font-semibold">
              Verify 2FA code to complete sign-in
            </p>
            <Input
              inputMode="numeric"
              maxLength={6}
              placeholder="6-digit code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <Button
              type="button"
              className="w-full rounded-full"
              disabled={mfaBusy}
              onClick={() => verifyTotp(verifiedFactors[0].id, true)}
            >
              {mfaBusy ? "Verifying..." : "Verify & Continue"}
            </Button>
          </div>
        )}

        {profile && (
          <form onSubmit={save} className="space-y-3">
            {fields.map(([k, label, maxLen]) => (
              <Input
                key={k}
                name={k}
                aria-label={label}
                placeholder={label}
                maxLength={maxLen}
                defaultValue={profile[k] ?? ""}
              />
            ))}
            <Button className="w-full rounded-full">Save details</Button>
          </form>
        )}

        <details
          open={initialMode === "reset"}
          className="rounded-2xl border border-black/10 p-3.5 dark:border-white/10"
        >
          <summary className="cursor-pointer text-sm font-semibold">
            {initialMode === "reset" ? "Set new password" : "Change password"}
          </summary>
          <form onSubmit={updatePassword} className="mt-3 space-y-2.5">
            <Input
              type="password"
              aria-label="New password"
              placeholder="New password (min. 8 characters)"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Input
              type="password"
              aria-label="Confirm new password"
              placeholder="Confirm new password"
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <Button
              type="submit"
              size="sm"
              className="w-full rounded-full"
              disabled={pwBusy}
            >
              {pwBusy ? "Updating..." : "Update password"}
            </Button>
          </form>
        </details>

        <details className="rounded-2xl border border-black/10 p-3.5 dark:border-white/10">
          <summary className="cursor-pointer text-sm font-semibold">
            Two-factor authentication (2FA){" "}
            <span className="text-xs font-normal text-muted-foreground">
              {verifiedFactors.length > 0 ? "• Enabled" : "• Off"}
            </span>
          </summary>
          <div className="mt-3 space-y-2.5 text-xs">
            {verifiedFactors.length > 0 ? (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  Authenticator app 2FA is active on this account.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-rose-600 hover:bg-rose-500/10"
                  disabled={mfaBusy}
                  onClick={() => removeTotp(verifiedFactors[0].id)}
                >
                  Disable 2FA
                </Button>
              </div>
            ) : enrollData ? (
              <div className="space-y-2.5">
                <p className="text-muted-foreground">
                  Scan this QR code in Google Authenticator / Authy, then enter
                  the 6-digit code.
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={enrollData.qr}
                  alt="2FA QR Code"
                  className="mx-auto size-40 rounded-xl border bg-white p-2"
                />
                <p className="break-all rounded-lg bg-muted p-2 font-mono text-[11px]">
                  Key: {enrollData.secret}
                </p>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={totpCode}
                  onChange={(e) =>
                    setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1 rounded-full"
                    disabled={mfaBusy}
                    onClick={() => verifyTotp(enrollData.id)}
                  >
                    Enable 2FA
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-full"
                    onClick={() => setEnrollData(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  Add an authenticator app to protect your account with a
                  6-digit verification code.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="rounded-full"
                  disabled={mfaBusy}
                  onClick={startEnrollTotp}
                >
                  Set up authenticator app
                </Button>
              </div>
            )}
          </div>
        </details>

        <p role="status" className="text-sm">
          {note}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" className="rounded-full" onClick={openQuote}>
            Open my quote
          </Button>
          <Button variant="ghost" className="rounded-full" onClick={logout}>
            Log out
          </Button>
        </div>
      </div>
      <div className="mx-auto max-w-2xl">
        <MyQuotes userId={id} />
      </div>
    </div>
  );
}
