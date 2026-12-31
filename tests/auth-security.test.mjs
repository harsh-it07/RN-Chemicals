import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { safeNextPath } from "../lib/supabase/auth.ts";

const APP_URL = process.env.TEST_APP_URL || "http://localhost:3000";

async function hasLiveApp() {
  try {
    const res = await fetch(`${APP_URL}/`, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    return res.status > 0;
  } catch {
    return false;
  }
}

test("safeNextPath allows recovery reset route and rejects open redirects", () => {
  assert.equal(safeNextPath("/account?mode=reset"), "/account?mode=reset");
  assert.equal(safeNextPath("/account?mode=reset&next=/admin"), "/account?mode=reset&next=/admin");
  assert.equal(safeNextPath("https://evil.example/reset"), "/account");
  assert.equal(safeNextPath("//evil.example/account"), "/account");
  assert.equal(safeNextPath("/account\r\nX-Injected: 1"), "/account");
});

test("authz and account components follow strict role and secret hygiene", () => {
  const authzSrc = fs.readFileSync(path.resolve("lib/supabase/authz.ts"), "utf8");
  const authzCode = authzSrc.replace(/\/\/.*$/gm, "");
  const accountSrc = fs.readFileSync(path.resolve("components/account.tsx"), "utf8");

  // Never trust user_metadata in executable authorization code.
  assert.equal(authzCode.includes("user_metadata"), false);
  // Enforce server-side MFA assurance level when TOTP is enrolled.
  assert.equal(authzSrc.includes("getAuthenticatorAssuranceLevel"), true);
  // Never leak SQL role-promotion internals in public signup/login UI.
  assert.equal(accountSrc.includes("profiles.role ="), false);
  assert.equal(accountSrc.includes("SQL Editor"), false);
  // Never spread raw FormData into profile updates or signup metadata.
  assert.equal(accountSrc.includes("...data"), false);
  assert.equal(accountSrc.includes("Object.fromEntries(new FormData"), false);
});

test("HTTP: /auth/callback enforces single-flow validation, replay rejection, and no-referrer", async (t) => {
  if (!(await hasLiveApp())) return t.skip(`No live app at ${APP_URL}`);

  const cases = [
    "/auth/callback",
    "/auth/callback?code=fake-replayed-code-12345&token_hash=fake-token-hash-12345&type=magiclink",
    "/auth/callback?code=short",
    "/auth/callback?code=invalid-replayed-pkce-code-999999&next=https://evil.example",
    "/auth/callback?token_hash=invalid-replayed-hash-999999&type=unknown",
    "/auth/callback?token_hash=invalid-replayed-hash-999999&type=recovery",
  ];

  for (const route of cases) {
    const res = await fetch(`${APP_URL}${route}`, { redirect: "manual" });
    assert.equal(res.status, 307, `expected 307 for ${route}, got ${res.status}`);
    assert.match(res.headers.get("location") ?? "", /\/account\?error=link$/);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
  }
});

test("HTTP: /auth/callback cannot replay a tampered token_hash or leak via referrer", async (t) => {
  if (!(await hasLiveApp())) return t.skip(`No live app at ${APP_URL}`);

  const oversized = "a".repeat(600);
  const res = await fetch(
    `${APP_URL}/auth/callback?token_hash=${oversized}&type=magiclink`,
    { redirect: "manual" },
  );
  assert.equal(res.status, 307);
  assert.match(res.headers.get("location") ?? "", /\/account\?error=link$/);
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
});
