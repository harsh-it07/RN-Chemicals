import test from "node:test";
import assert from "node:assert/strict";
import {
  clampOrderQty,
  isValidProductId,
  MAX_CART_ITEMS,
  MAX_ORDER_QTY,
  MAX_STOCK_QTY,
  parsePositiveOrderQty,
  parseStockQty,
  parseUnitRate,
  sanitizeCartLines,
} from "../lib/quantities.ts";

test("parsePositiveOrderQty enforces [1, 10000] whole numbers strictly", () => {
  // Valid boundaries
  assert.equal(parsePositiveOrderQty(1), 1);
  assert.equal(parsePositiveOrderQty(50), 50);
  assert.equal(parsePositiveOrderQty(MAX_ORDER_QTY), 10000);
  assert.equal(parsePositiveOrderQty("1"), 1);
  assert.equal(parsePositiveOrderQty(" 10000 "), 10000);

  // Invalid boundaries & malformed values
  for (const bad of [
    0,
    -1,
    -10000,
    10001,
    99999,
    1.5,
    0.1,
    NaN,
    Infinity,
    -Infinity,
    "",
    "0",
    "01",
    "-5",
    "1.0",
    "1.5",
    "1e2",
    "10abc",
    "10001",
    null,
    undefined,
    true,
    {},
    [],
  ]) {
    assert.equal(parsePositiveOrderQty(bad), null, `expected null for ${String(bad)}`);
  }
});

test("clampOrderQty handles stepper boundaries cleanly", () => {
  assert.equal(clampOrderQty(0), 1);
  assert.equal(clampOrderQty(-5), 1);
  assert.equal(clampOrderQty(NaN), 1);
  assert.equal(clampOrderQty(Infinity), 1);
  assert.equal(clampOrderQty(3.9), 3);
  assert.equal(clampOrderQty(10000), 10000);
  assert.equal(clampOrderQty(10001), 10000);
});

test("parseStockQty enforces null (untracked) or integer [0, 1000000]", () => {
  assert.deepEqual(parseStockQty(""), { ok: true, value: null });
  assert.deepEqual(parseStockQty("  "), { ok: true, value: null });
  assert.deepEqual(parseStockQty(null), { ok: true, value: null });
  assert.deepEqual(parseStockQty(0), { ok: true, value: 0 });
  assert.deepEqual(parseStockQty("0"), { ok: true, value: 0 });
  assert.deepEqual(parseStockQty(MAX_STOCK_QTY), { ok: true, value: 1000000 });
  assert.deepEqual(parseStockQty("1000000"), { ok: true, value: 1000000 });

  for (const bad of [-1, 1000001, 2.5, NaN, Infinity, "-1", "01", "1.5", "1000001", "1e3", "abc", true]) {
    assert.equal(parseStockQty(bad).ok, false, `expected invalid for ${String(bad)}`);
  }
});

test("parseUnitRate enforces finite positive 2-decimal currency amounts", () => {
  assert.equal(parseUnitRate(0.01), 0.01);
  assert.equal(parseUnitRate("10.005"), 10.01);
  assert.equal(parseUnitRate(99999999.99), 99999999.99);
  assert.equal(parseUnitRate(""), null);
  assert.equal(parseUnitRate(null), null);

  for (const bad of [0, -0.01, 0.001, 100000000, NaN, Infinity, "NaN", "1e5", "10x", true]) {
    assert.equal(parseUnitRate(bad), null, `expected null for ${String(bad)}`);
  }
});

test("isValidProductId accepts only positive safe integers", () => {
  assert.equal(isValidProductId(1), true);
  assert.equal(isValidProductId(251), true);
  for (const bad of [0, -1, 1.5, NaN, Infinity, "1", null, undefined]) {
    assert.equal(isValidProductId(bad), false, `expected false for ${String(bad)}`);
  }
});

test("sanitizeCartLines deduplicates, drops invalid entries, and caps at 100 lines", () => {
  const dirty = [
    { product_id: 1, quantity: 5, requested_rate: 12.345 },
    { product_id: 1, quantity: 999 }, // duplicate -> dropped
    { product_id: 2, quantity: 0 }, // zero -> dropped
    { product_id: 3, quantity: -2 }, // negative -> dropped
    { product_id: 4, quantity: 1.5 }, // fractional -> dropped
    { product_id: 5, quantity: 10001 }, // > max -> dropped
    { product_id: 0, quantity: 1 }, // invalid id -> dropped
    { product_id: 6, quantity: "3" }, // string qty -> dropped
    { product_id: 7, quantity: 10, requested_rate: -5 }, // bad rate cleared, line kept
    null,
    "garbage",
  ];
  assert.deepEqual(sanitizeCartLines(dirty), [
    { product_id: 1, quantity: 5, requested_rate: 12.35 },
    { product_id: 7, quantity: 10 },
  ]);

  const oversized = Array.from({ length: 120 }, (_, i) => ({
    product_id: i + 1,
    quantity: 1,
  }));
  assert.equal(sanitizeCartLines(oversized).length, MAX_CART_ITEMS);
  assert.deepEqual(sanitizeCartLines({ not: "array" }), []);
});
