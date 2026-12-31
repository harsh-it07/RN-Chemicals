import test from "node:test";
import assert from "node:assert/strict";
import {
  isAdminPath,
  isApiPath,
  isPublicPath,
  safeNextPath,
} from "../lib/supabase/auth.ts";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const HAS_SUPABASE_ENV = Boolean(SUPABASE_URL && SUPABASE_KEY);

const hasLiveApp = async () => {
  try {
    const r = await fetch(`${BASE_URL}/`, { signal: AbortSignal.timeout(15000) });
    return r.ok;
  } catch {
    return false;
  }
};

// 1. Unit tests: deny-by-default route classification
test("isPublicPath allows only explicit public routes", () => {
  for (const p of [
    "/",
    "/products",
    "/products/",
    "/products/1",
    "/products/251",
    "/contact",
    "/account",
    "/auth/callback",
  ]) {
    assert.equal(isPublicPath(p), true, `expected public: ${p}`);
  }
});

test("isPublicPath denies admin, API, subpaths, case variants, and unknown routes by default", () => {
  for (const p of [
    "/admin",
    "/admin/",
    "/ADMIN",
    "/admin/users",
    "/admin/products",
    "/products/admin",
    "/products/0",
    "/products/-1",
    "/products/1.0",
    "/products/1e0",
    "/products/1/edit",
    "/api",
    "/api/admin",
    "/api/quotes",
    "/orders",
    "/settings",
    "/dashboard",
    "/internal/debug",
    "/future-private-route",
  ]) {
    assert.equal(isPublicPath(p), false, `expected protected: ${p}`);
  }
});

test("isApiPath and isAdminPath normalize casing and trailing slashes", () => {
  assert.equal(isApiPath("/api/orders"), true);
  assert.equal(isApiPath("/API/admin"), true);
  assert.equal(isApiPath("/api-docs"), false);
  assert.equal(isAdminPath("/admin"), true);
  assert.equal(isAdminPath("/ADMIN/"), true);
  assert.equal(isAdminPath("/administrator"), false);
});

// 2. Unit tests: open-redirect and control-character hardening
test("safeNextPath allows only known same-origin relative paths", () => {
  assert.equal(safeNextPath("/"), "/");
  assert.equal(safeNextPath("/products"), "/products");
  assert.equal(safeNextPath("/products/41"), "/products/41");
  assert.equal(
    safeNextPath("/products?category=Taski"),
    "/products?category=Taski",
  );
  assert.equal(safeNextPath("/admin"), "/admin");
  assert.equal(safeNextPath("/admin?tab=orders"), "/admin?tab=orders");
  assert.equal(safeNextPath("/account"), "/account");
  assert.equal(safeNextPath("/contact"), "/contact");
});

test("safeNextPath rejects open redirects, control characters, and unlisted routes", () => {
  for (const bad of [
    null,
    undefined,
    "",
    "https://evil.com",
    "http://evil.com/admin",
    "//evil.com",
    "//evil.com/admin",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "/\r/evil.com",
    " /admin",
    "/admin ",
    "javascript:alert(1)",
    "/api/admin",
    "/products/not-a-number",
    "/products/1/edit",
    "/unknown-private-route",
  ]) {
    assert.equal(
      safeNextPath(bad, "/account"),
      "/account",
      `expected fallback for: ${JSON.stringify(bad)}`,
    );
  }
});

// 3. Live HTTP regression tests (unauthenticated & forged-cookie requests)
test("HTTP: unauthenticated requests to protected and unlisted routes are denied", async (t) => {
  if (!(await hasLiveApp())) {
    t.skip(`App not running at ${BASE_URL}`);
    return;
  }

  for (const p of [
    "/admin",
    "/admin/settings",
    "/ADMIN",
    "/orders",
    "/settings",
    "/unlisted-private-route",
    "/products/1/edit",
  ]) {
    const res = await fetch(`${BASE_URL}${p}`, { redirect: "manual" });
    assert.equal(res.status, 307, `expected 307 for ${p}, got ${res.status}`);
    const loc = res.headers.get("location") ?? "";
    assert.match(loc, /^(\/account\?next=|http:\/\/localhost:3000\/account\?next=)/, `bad redirect for ${p}: ${loc}`);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/i, `missing no-store on ${p}`);
  }
});

test("HTTP: unauthenticated API requests return 401 JSON (deny-by-default)", async (t) => {
  if (!(await hasLiveApp())) {
    t.skip(`App not running at ${BASE_URL}`);
    return;
  }

  for (const method of ["GET", "POST"]) {
    const res = await fetch(`${BASE_URL}/api/admin/probe`, {
      method,
      redirect: "manual",
    });
    assert.equal(res.status, 401, `expected 401 for ${method} /api/admin/probe`);
    const body = await res.json();
    assert.equal(body.error, "Unauthorized");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/i);
  }
});

test("HTTP: forged session cookies cannot access /admin", async (t) => {
  if (!(await hasLiveApp()) || !HAS_SUPABASE_ENV) {
    t.skip(`App or Supabase env not available at ${BASE_URL}`);
    return;
  }

  const ref = new URL(SUPABASE_URL).hostname.split(".")[0];
  const fakeCookie = `sb-${ref}-auth-token=base64-eyJhbGciOiJub25lIn0.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiLCJyb2xlIjoiYWRtaW4ifQ.invalid`;
  const res = await fetch(`${BASE_URL}/admin`, {
    redirect: "manual",
    headers: { Cookie: fakeCookie },
  });
  assert.equal(res.status, 307, `forged cookie must not access /admin (got ${res.status})`);
  assert.match(res.headers.get("location") ?? "", /\/account\?next=/);
});

test("HTTP: auth callback blocks open redirects and sets no-store", async (t) => {
  if (!(await hasLiveApp())) {
    t.skip(`App not running at ${BASE_URL}`);
    return;
  }

  for (const next of ["https://evil.com", "//evil.com", "/\\evil.com"]) {
    const res = await fetch(
      `${BASE_URL}/auth/callback?code=invalid&next=${encodeURIComponent(next)}`,
      { redirect: "manual" },
    );
    assert.equal(res.status, 307);
    const loc = res.headers.get("location") ?? "";
    assert.equal(
      loc.includes("evil.com"),
      false,
      `open redirect leaked for ${next}: ${loc}`,
    );
    assert.match(res.headers.get("cache-control") ?? "", /no-store/i);
  }
});

test("HTTP: responses include baseline security headers", async (t) => {
  if (!(await hasLiveApp())) {
    t.skip(`App not running at ${BASE_URL}`);
    return;
  }

  const res = await fetch(`${BASE_URL}/account`);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(
    res.headers.get("referrer-policy"),
    "strict-origin-when-cross-origin",
  );
  assert.ok(res.headers.get("permissions-policy"));
});

// 4. Live Supabase REST/RPC regression tests (anonymous & forged-token requests)
test("Supabase REST: anonymous callers cannot read private tables", async (t) => {
  if (!HAS_SUPABASE_ENV) {
    t.skip("NEXT_PUBLIC_SUPABASE_URL / PUBLISHABLE_KEY not set");
    return;
  }
  for (const tbl of [
    "profiles",
    "quotes",
    "quote_items",
    "quote_notes",
    "contact_messages",
  ]) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${tbl}?select=*&limit=5`, {
      headers: { apikey: SUPABASE_KEY },
    });
    assert.equal(
      res.status,
      401,
      `anon must not read public.${tbl} (got HTTP ${res.status})`,
    );
  }
});

test("Supabase REST: anonymous callers cannot mutate catalog, orders, or profiles", async (t) => {
  if (!HAS_SUPABASE_ENV) {
    t.skip("NEXT_PUBLIC_SUPABASE_URL / PUBLISHABLE_KEY not set");
    return;
  }
  const attempts = [
    ["POST", "products", { name_en: "Injected", uom: "PCS", base_rate: 1, gst_percent: 0, price_list: "pratap_nagar", category_id: 1 }],
    ["PATCH", "products?id=eq.1", { base_rate: 1 }],
    ["DELETE", "products?id=eq.1", undefined],
    ["POST", "categories", { name: "Injected" }],
    ["PATCH", "quotes?id=eq.1", { status: "dispatched" }],
    ["PATCH", "quote_items?id=eq.1", { final_negotiated_rate: 1 }],
    ["POST", "quote_notes", { quote_id: 1, body: "Injected" }],
    ["PATCH", "profiles?id=eq.00000000-0000-0000-0000-000000000000", { role: "admin" }],
  ];

  for (const [method, path, payload] of attempts) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: SUPABASE_KEY,
        "Content-Type": "application/json",
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    assert.equal(
      res.status === 401 || res.status === 403,
      true,
      `anon ${method} ${path} must be denied (got HTTP ${res.status})`,
    );
  }
});

test("Supabase REST: forged bearer tokens are rejected on private tables", async (t) => {
  if (!HAS_SUPABASE_ENV) {
    t.skip("NEXT_PUBLIC_SUPABASE_URL / PUBLISHABLE_KEY not set");
    return;
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/quotes?select=*&limit=1`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization:
        "Bearer eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiLCJyb2xlIjoiYWRtaW4ifQ.",
    },
  });
  assert.equal(
    res.status === 401 || res.status === 403,
    true,
    `forged JWT must be denied (got HTTP ${res.status})`,
  );
});

test("Supabase RPC: anonymous callers cannot execute submit_quote or respond_to_quote", async (t) => {
  if (!HAS_SUPABASE_ENV) {
    t.skip("NEXT_PUBLIC_SUPABASE_URL / PUBLISHABLE_KEY not set");
    return;
  }
  const submit = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_quote`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_items: [{ product_id: 1, quantity: 1 }],
      p_business: "Unauthorized",
      p_address: "Unauthorized 123",
      p_phone: "9876543210",
    }),
  });
  assert.equal(submit.status === 401 || submit.status === 403, true);

  const respond = await fetch(`${SUPABASE_URL}/rest/v1/rpc/respond_to_quote`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ p_quote: 1, p_accept: true }),
  });
  assert.equal(respond.status === 401 || respond.status === 403, true);
});
