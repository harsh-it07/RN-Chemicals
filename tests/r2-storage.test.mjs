import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildBillObjectKey,
  buildProductImageObjectKey,
  buildR2Endpoint,
  buildR2PublicUrl,
  parseR2PublicBaseUrl,
  validateR2AccountId,
  validateR2BucketName,
  validateR2ObjectKey,
} from "../lib/r2-keys.ts";

test("R2 account ID, endpoint, and bucket validators enforce strict formats", () => {
  const id = "cc5daa18ba6eb8c4de8df8c8107a2989";
  assert.equal(validateR2AccountId(id), id);
  assert.equal(validateR2AccountId(id.toUpperCase()), id);
  assert.equal(buildR2Endpoint(id), `https://${id}.r2.cloudflarestorage.com`);

  for (const badId of ["", "not-hex", id.slice(0, 10), `${id}!`]) {
    assert.equal(validateR2AccountId(badId), null);
    assert.throws(() => buildR2Endpoint(badId));
  }

  assert.equal(validateR2BucketName("rn-chemicals-images"), "rn-chemicals-images");
  assert.equal(validateR2BucketName("rn-chemicals-private"), "rn-chemicals-private");
  for (const badBucket of ["", "ab", "UPPERCASE", "-bad", "bad-", "has_underscore", "has.dot"]) {
    assert.equal(validateR2BucketName(badBucket), null);
  }
});

test("R2 object key and public URL builders block traversal, wrong prefixes, and non-HTTPS", () => {
  const imgKey = buildProductImageObjectKey("webp");
  assert.match(imgKey, /^products\/[0-9a-f-]{36}\.webp$/);
  assert.throws(() => buildProductImageObjectKey("svg"));

  const url = buildR2PublicUrl("https://images.rnchemicals.in/", imgKey);
  assert.equal(url, `https://images.rnchemicals.in/${imgKey}`);

  for (const badKey of [
    "",
    "bills/quote-1-abc.pdf",
    "products/../secret.pdf",
    "products//double.png",
    "products/a\\b.png",
    "products/a b.png",
    "products/a.png?x=1",
    "products/a.png#frag",
  ]) {
    assert.equal(validateR2ObjectKey(badKey, "products/"), null, `expected reject: ${badKey}`);
  }

  for (const badBase of [
    "",
    "http://images.rnchemicals.in",
    "https://user:pass@images.rnchemicals.in",
    "https://images.rnchemicals.in?foo=bar",
    "javascript:alert(1)",
  ]) {
    assert.equal(parseR2PublicBaseUrl(badBase), null, `expected reject: ${badBase}`);
  }
});

test("buildBillObjectKey changes deterministically whenever quote data changes", () => {
  const base = {
    id: 42,
    status: "pending",
    total_amount: 378,
    business_name: "Test Hotel",
    delivery_address: "Jaipur",
    phone: "9414695652",
    customer_note: null,
    items: [
      {
        id: 1,
        product_id: 5,
        name_en: "Phenyl 5L",
        uom: "CAN",
        base_rate: 100,
        gst_percent: 18,
        quantity: 2,
        requested_rate: null,
        final_negotiated_rate: null,
      },
    ],
  };

  const k1 = buildBillObjectKey(base);
  const k2 = buildBillObjectKey({ ...base, items: [...base.items] });
  const kRateChanged = buildBillObjectKey({
    ...base,
    total_amount: 300,
    items: [{ ...base.items[0], final_negotiated_rate: 90 }],
  });
  const kStatusChanged = buildBillObjectKey({ ...base, status: "accepted" });

  assert.match(k1, /^bills\/quote-42-[0-9a-f]{16}\.pdf$/);
  assert.equal(k1, k2);
  assert.notEqual(k1, kRateChanged);
  assert.notEqual(k1, kStatusChanged);
  assert.throws(() => buildBillObjectKey({ ...base, id: 0 }));
});

test("static security checks: R2 separation, no Supabase storage writes, auth before R2", () => {
  const uploadSrc = fs.readFileSync(
    path.resolve("app/api/admin/upload-image/route.ts"),
    "utf8",
  );
  assert.equal(uploadSrc.includes("db.storage"), false);
  assert.equal(uploadSrc.includes("uploadR2ProductImage"), true);
  assert.ok(
    uploadSrc.indexOf("await db.auth.getUser()") < uploadSrc.indexOf("if (!isR2ImagesConfigured())"),
    "Auth check must run before R2 configuration check",
  );

  const pdfSrc = fs.readFileSync(
    path.resolve("app/api/quotes/[id]/pdf/route.ts"),
    "utf8",
  );
  assert.ok(
    pdfSrc.indexOf('from("quotes")') < pdfSrc.indexOf("await getR2PrivatePdf("),
    "RLS-scoped quote query must run before reading private PDF from R2",
  );
  assert.equal(pdfSrc.includes("private, no-store"), true);

  const r2Src = fs.readFileSync(path.resolve("lib/r2.ts"), "utf8");
  assert.equal(r2Src.includes("bucket === imagesBucket"), true);
  assert.equal(r2Src.includes("NEXT_PUBLIC_"), false);
});
