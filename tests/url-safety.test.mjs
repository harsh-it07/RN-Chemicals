import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidEmailAddress,
  safeImageSrc,
  safeMailtoHref,
  safeTelHref,
} from "../lib/safe-url.ts";

test("isValidEmailAddress and safeMailtoHref block mailto query and header injection", () => {
  assert.equal(isValidEmailAddress("buyer@example.com"), true);
  assert.equal(safeMailtoHref("buyer@example.com"), "mailto:buyer@example.com");
  assert.equal(
    safeMailtoHref("  sales+rn@rn-chemicals.co.in "),
    "mailto:sales%2Brn@rn-chemicals.co.in",
  );

  for (const bad of [
    "",
    "not-an-email",
    "a@b.c",
    "victim@example.com?subject=evil&body=phish",
    "victim@example.com#frag",
    "a@b.com;c@d.com",
    "a@b.com,c@d.com",
    "a@b.com\r\nBcc:evil@x.com",
    "javascript:alert(1)@x.com",
    `${"a".repeat(195)}@b.com`,
  ]) {
    assert.equal(isValidEmailAddress(bad), false, `expected invalid email: ${bad}`);
    assert.equal(safeMailtoHref(bad), null, `expected null mailto: ${bad}`);
  }
});

test("safeImageSrc allows only local /products/* files and clean https:// URLs", () => {
  assert.equal(safeImageSrc("/products/chemical-can.jpg"), "/products/chemical-can.jpg");
  assert.equal(
    safeImageSrc("https://znikvctlkcufdkpmpqjc.supabase.co/storage/v1/object/public/product-images/a.png"),
    "https://znikvctlkcufdkpmpqjc.supabase.co/storage/v1/object/public/product-images/a.png",
  );

  for (const bad of [
    "",
    "javascript:alert(1)",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "http://example.com/a.jpg",
    "//evil.example/a.jpg",
    "/products/../secret.txt",
    "/products/sub/a.jpg",
    "/other/a.jpg",
    "https://user:pass@evil.example/a.jpg",
    "https://evil.example",
    "https://evil.example/a.jpg\n",
  ]) {
    assert.equal(safeImageSrc(bad), null, `expected null image src: ${bad}`);
  }
});

test("safeTelHref permits only strict phone numbers", () => {
  assert.equal(safeTelHref("+91 94146 95652"), "tel:+919414695652");
  assert.equal(safeTelHref("9414695652"), "tel:9414695652");
  for (const bad of ["", "javascript:1", "94146;ext=1", "123", "+9194146956529999"]) {
    assert.equal(safeTelHref(bad), null, `expected null tel href: ${bad}`);
  }
});
