import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  detectImageMimeFromBytes,
  MAX_IMAGE_BYTES,
  validateUploadedImage,
} from "../lib/file-upload.ts";

const APP_URL = process.env.TEST_APP_URL || "http://localhost:3000";
const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPA_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

function walkCode(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCode(full, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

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

test("static scan: zero unsafe XSS, eval, or dynamic filter/SQL sinks in production code", () => {
  const files = [
    ...walkCode(path.resolve("app")),
    ...walkCode(path.resolve("components")),
    ...walkCode(path.resolve("lib")),
  ];
  const forbidden = [
    /dangerouslySetInnerHTML/,
    /\.innerHTML\b/,
    /\.outerHTML\b/,
    /insertAdjacentHTML\(/,
    /document\.write\(/,
    /\beval\(/,
    /\bnew Function\(/,
    /\.or\(\s*`/,
    /\.filter\(\s*`/,
    /\.textSearch\(/,
    /Object\.fromEntries\(\s*new FormData/,
  ];
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(process.cwd(), file);
    for (const re of forbidden) {
      assert.equal(re.test(src), false, `Forbidden sink ${re} found in ${rel}`);
    }
  }
});

test("validateUploadedImage verifies real binary magic bytes and rejects spoofed/malicious files", () => {
  const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const validWebp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);

  assert.equal(detectImageMimeFromBytes(validJpeg), "image/jpeg");
  assert.equal(detectImageMimeFromBytes(validPng), "image/png");
  assert.equal(detectImageMimeFromBytes(validWebp), "image/webp");
  assert.deepEqual(validateUploadedImage("image/jpeg", validJpeg), {
    ok: true,
    mime: "image/jpeg",
    ext: "jpg",
  });
  assert.deepEqual(validateUploadedImage("image/png", validPng), {
    ok: true,
    mime: "image/png",
    ext: "png",
  });
  assert.deepEqual(validateUploadedImage("image/webp", validWebp), {
    ok: true,
    mime: "image/webp",
    ext: "webp",
  });

  // Spoofed MIME mismatch
  assert.equal(validateUploadedImage("image/png", validJpeg).ok, false);
  // SVG XSS disguised as PNG
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(validateUploadedImage("image/png", svg).ok, false);
  assert.equal(validateUploadedImage("image/svg+xml", svg).ok, false);
  // Windows PE executable disguised as JPEG
  const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]);
  assert.equal(validateUploadedImage("image/jpeg", exe).ok, false);
  // ELF executable disguised as WebP
  const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0]);
  assert.equal(validateUploadedImage("image/webp", elf).ok, false);
  // Empty & oversized files
  assert.equal(validateUploadedImage("image/jpeg", new Uint8Array([])).ok, false);
  assert.equal(validateUploadedImage("image/jpeg", new Uint8Array(MAX_IMAGE_BYTES + 1)).ok, false);
});

test("HTTP: restrictive CSP, COOP, CORP, and no X-Powered-By headers are served", async (t) => {
  if (!(await hasLiveApp())) return t.skip(`No live app at ${APP_URL}`);

  for (const route of ["/", "/products", "/contact", "/account"]) {
    const res = await fetch(`${APP_URL}${route}`, { redirect: "manual" });
    const csp = res.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("default-src 'self'"), `missing default-src on ${route}`);
    assert.ok(csp.includes("object-src 'none'"), `missing object-src on ${route}`);
    assert.ok(csp.includes("frame-ancestors 'none'"), `missing frame-ancestors on ${route}`);
    assert.ok(csp.includes("base-uri 'self'"), `missing base-uri on ${route}`);
    assert.ok(csp.includes("form-action 'self'"), `missing form-action on ${route}`);
    assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(csp.includes("unsafe-eval") && process.env.NODE_ENV === "production", false);
  }
});

test("HTTP: unauthenticated and cross-origin POST /api/admin/upload-image are denied", async (t) => {
  if (!(await hasLiveApp())) return t.skip(`No live app at ${APP_URL}`);

  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])], {
      type: "image/jpeg",
    }),
    "evil.jpg",
  );
  const res = await fetch(`${APP_URL}/api/admin/upload-image`, {
    method: "POST",
    body: form,
    redirect: "manual",
  });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("cache-control"), "private, no-store");

  // Cross-origin CSRF probe (even with spoofed headers, proxy returns 401 or handler returns 403)
  const cross = await fetch(`${APP_URL}/api/admin/upload-image`, {
    method: "POST",
    headers: { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
    body: form,
    redirect: "manual",
  });
  assert.ok([401, 403].includes(cross.status), `expected 401/403, got ${cross.status}`);
});

test("static check: upload-image enforces explicit CSRF Origin and Sec-Fetch-Site checks", () => {
  const src = fs.readFileSync(path.resolve("app/api/admin/upload-image/route.ts"), "utf8");
  assert.equal(src.includes("sec-fetch-site"), true);
  assert.equal(src.includes('request.headers.get("origin")'), true);
  assert.equal(src.includes("getExpectedOrigin"), true);
});

test("HTTP: unauthenticated GET /api/quotes/:id/pdf is denied with 401 and no-store", async (t) => {
  if (!(await hasLiveApp())) return t.skip(`No live app at ${APP_URL}`);

  for (const id of ["1", "0", "-1", "abc"]) {
    const res = await fetch(`${APP_URL}/api/quotes/${id}/pdf`, { redirect: "manual" });
    assert.ok([400, 401].includes(res.status), `expected 400/401 for id=${id}, got ${res.status}`);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
  }
});

test("Supabase REST: SQL/PostgREST injection payloads on products fail closed", async (t) => {
  if (!SUPA_URL || !SUPA_KEY) return t.skip("Supabase env vars not set");

  const headers = { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` };
  // Invalid integer cast in PostgREST filter or WAF returns 400/403/404 (never executes SQL or dumps hidden rows)
  const r1 = await fetch(
    `${SUPA_URL}/rest/v1/products?select=id&id=eq.${encodeURIComponent("1 OR 1=1")}`,
    { headers },
  );
  assert.ok([400, 403, 404].includes(r1.status), `expected 400/403/404, got ${r1.status}`);

  // Attempt filter injection in price_list string either returns 403 (WAF) or 0 rows
  const r2 = await fetch(
    `${SUPA_URL}/rest/v1/products?select=id&price_list=eq.${encodeURIComponent("pratap_nagar' OR '1'='1")}`,
    { headers },
  );
  if (r2.status === 200) {
    const rows = await r2.json();
    assert.deepEqual(rows, []);
  } else {
    assert.ok([400, 403].includes(r2.status), `expected 200/400/403, got ${r2.status}`);
  }
});
