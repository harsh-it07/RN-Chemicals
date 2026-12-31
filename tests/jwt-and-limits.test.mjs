import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validateVerifiedClaims } from "../lib/supabase/jwt.ts";
import { ConcurrencyGuard, SlidingWindowLimiter, withTimeout } from "../lib/rate-limit.ts";

const SUPA_URL = "https://znikvctlkcufdkpmpqjc.supabase.co";
const VALID_SUB = "41b67138-81bd-4a7e-9e10-fdd888945592";
const NOW = 1_800_000_000;

function validHeader() {
  return { alg: "ES256", typ: "JWT", kid: "653a9bea-1f21-413c-b0af-ee7f7ae0f4f8" };
}
function validClaims() {
  return {
    iss: `${SUPA_URL}/auth/v1`,
    aud: "authenticated",
    sub: VALID_SUB,
    role: "authenticated",
    iat: NOW - 10,
    nbf: NOW - 10,
    exp: NOW + 3600,
  };
}

test("validateVerifiedClaims enforces ES256 allowlist, issuer, audience, purpose, sub, and exp", () => {
  assert.deepEqual(validateVerifiedClaims(validHeader(), validClaims(), SUPA_URL, NOW), {
    ok: true,
    sub: VALID_SUB,
  });

  // Disallowed algorithms (including none, HS256, RS256)
  for (const alg of ["none", "HS256", "HS384", "HS512", "RS256", "", undefined]) {
    assert.equal(
      validateVerifiedClaims({ ...validHeader(), alg }, validClaims(), SUPA_URL, NOW).ok,
      false,
      `expected rejection for alg=${String(alg)}`,
    );
  }
  // Wrong typ
  assert.equal(validateVerifiedClaims({ ...validHeader(), typ: "JWE" }, validClaims(), SUPA_URL, NOW).ok, false);
  // Wrong issuer
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), iss: "https://evil.example/auth/v1" }, SUPA_URL, NOW).ok, false);
  // Wrong audience
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), aud: "anon" }, SUPA_URL, NOW).ok, false);
  // Wrong role/purpose (e.g., anon or service_role)
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), role: "anon" }, SUPA_URL, NOW).ok, false);
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), role: "service_role" }, SUPA_URL, NOW).ok, false);
  // Invalid subject
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), sub: "not-a-uuid" }, SUPA_URL, NOW).ok, false);
  // Expired, future nbf, future iat
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), exp: NOW }, SUPA_URL, NOW).ok, false);
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), nbf: NOW + 120 }, SUPA_URL, NOW).ok, false);
  assert.equal(validateVerifiedClaims(validHeader(), { ...validClaims(), iat: NOW + 120 }, SUPA_URL, NOW).ok, false);
});

test("SlidingWindowLimiter, ConcurrencyGuard, and withTimeout enforce resource bounds", async () => {
  const lim = new SlidingWindowLimiter(2, 1000);
  assert.equal(lim.check("u1", 0).allowed, true);
  assert.equal(lim.check("u1", 100).allowed, true);
  const blocked = lim.check("u1", 200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 1);
  assert.equal(lim.check("u1", 1001).allowed, true);

  const cg = new ConcurrencyGuard(2);
  assert.equal(cg.tryAcquire(), true);
  assert.equal(cg.tryAcquire(), true);
  assert.equal(cg.tryAcquire(), false);
  cg.release();
  assert.equal(cg.tryAcquire(), true);

  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 30, "Slow task"),
    /timed out/,
  );
  assert.equal(await withTimeout(Promise.resolve("ok"), 500), "ok");
});

test("static scan: zero non-cryptographic Math.random() calls in production code", () => {
  const dirs = ["app", "components", "lib", "scripts"];
  const walk = (d) => {
    if (!fs.existsSync(d)) return [];
    const res = [];
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) res.push(...walk(full));
      else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) res.push(full);
    }
    return res;
  };
  for (const file of dirs.flatMap((d) => walk(path.resolve(d)))) {
    const src = fs.readFileSync(file, "utf8");
    assert.equal(/\bMath\.random\s*\(/.test(src), false, `Found Math.random in ${file}`);
  }
});
