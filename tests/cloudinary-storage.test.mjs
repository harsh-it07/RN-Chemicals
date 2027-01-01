import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildCloudinaryUploadEndpoint,
  buildProductPublicId,
  CLOUDINARY_PRODUCTS_FOLDER,
  signCloudinaryParams,
  validateCloudinaryCloudName,
  validateCloudinarySecureUrl,
} from "../lib/cloudinary-helpers.ts";

test("Cloudinary cloud name and endpoint validators block injection", () => {
  assert.equal(validateCloudinaryCloudName("rn-chemicals_01"), "rn-chemicals_01");
  assert.equal(
    buildCloudinaryUploadEndpoint("rn-chemicals"),
    "https://api.cloudinary.com/v1_1/rn-chemicals/image/upload",
  );
  for (const bad of ["", "a", "-bad", "bad/path", "bad?x=1", "https://evil.com"]) {
    assert.equal(validateCloudinaryCloudName(bad), null, `expected reject: ${bad}`);
    assert.throws(() => buildCloudinaryUploadEndpoint(bad));
  }
});

test("signCloudinaryParams produces deterministic sorted SHA-256 signature excluding reserved fields", () => {
  const secret = "test_secret_value_12345";
  const sig = signCloudinaryParams(
    {
      timestamp: "1700000000",
      public_id: "abc",
      folder: CLOUDINARY_PRODUCTS_FOLDER,
      overwrite: "false",
      file: "IGNORED",
      api_key: "IGNORED",
      cloud_name: "IGNORED",
      signature: "IGNORED",
    },
    secret,
  );
  const expected = createHash("sha256")
    .update(
      `folder=${CLOUDINARY_PRODUCTS_FOLDER}&overwrite=false&public_id=abc&timestamp=1700000000${secret}`,
    )
    .digest("hex");
  assert.equal(sig, expected);
  assert.match(sig, /^[a-f0-9]{64}$/);
  assert.match(buildProductPublicId(), /^[0-9a-f-]{36}$/);
});

test("validateCloudinarySecureUrl enforces res.cloudinary.com and exact cloud name", () => {
  const ok =
    "https://res.cloudinary.com/rn-chemicals/image/upload/v1700000000/rn-chemicals/products/abc.webp";
  assert.equal(validateCloudinarySecureUrl(ok, "rn-chemicals"), ok);

  for (const bad of [
    "",
    "http://res.cloudinary.com/rn-chemicals/image/upload/a.jpg",
    "https://evil.example/rn-chemicals/image/upload/a.jpg",
    "https://res.cloudinary.com/other-cloud/image/upload/a.jpg",
    "https://res.cloudinary.com/rn-chemicals/raw/upload/a.pdf",
    "https://res.cloudinary.com/rn-chemicals/image/upload/../secret.png",
    "https://user:pass@res.cloudinary.com/rn-chemicals/image/upload/a.jpg",
    "https://res.cloudinary.com/rn-chemicals/image/upload/a.jpg?x=1",
  ]) {
    assert.equal(validateCloudinarySecureUrl(bad, "rn-chemicals"), null, `expected reject: ${bad}`);
  }
});

test("static security checks: Cloudinary only (no Supabase Storage), auth before config, PDFs stay in memory", () => {
  const uploadSrc = fs.readFileSync(
    path.resolve("app/api/admin/upload-image/route.ts"),
    "utf8",
  );
  assert.equal(uploadSrc.includes("db.storage"), false);
  assert.equal(uploadSrc.includes("uploadCloudinaryProductImage"), true);
  assert.ok(
    uploadSrc.indexOf("await db.auth.getUser()") <
      uploadSrc.indexOf("if (!isCloudinaryConfigured())"),
    "Auth check must run before Cloudinary configuration check",
  );

  const cloudSrc = fs.readFileSync(path.resolve("lib/cloudinary.ts"), "utf8");
  assert.equal(cloudSrc.includes("NEXT_PUBLIC_"), false);

  const pdfSrc = fs.readFileSync(path.resolve("app/api/quotes/[id]/pdf/route.ts"), "utf8");
  assert.equal(pdfSrc.includes("cloudinary"), false);
  assert.equal(pdfSrc.includes("private, no-store"), true);
});
