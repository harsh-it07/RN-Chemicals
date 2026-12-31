import test from "node:test";
import assert from "node:assert/strict";
import {
  allowedTransitions,
  calcOrderTotals,
  isLocked,
  listTotal,
  round2,
} from "../lib/quotes.ts";

test("round2 rounds half-paise edge cases deterministically", () => {
  assert.equal(round2(10.005), 10.01);
  assert.equal(round2(2.2 * 3), 6.6);
  assert.equal(round2(0.1 + 0.2), 0.3);
});

test("calcOrderTotals computes exact per-line GST, CGST/SGST split, and savings", () => {
  const items = [
    {
      id: 1,
      name_en: "Item A",
      uom: "PCS",
      base_rate: 100,
      gst_percent: 18,
      quantity: 3,
      requested_rate: 85,
      final_negotiated_rate: 90,
    },
    {
      id: 2,
      name_en: "Item B",
      uom: "PKT",
      base_rate: 33.33,
      gst_percent: 5,
      quantity: 3,
      requested_rate: null,
      final_negotiated_rate: null,
    },
  ];

  const t = calcOrderTotals(items);
  // Item A: taxable=270.00, gst=48.60, total=318.60
  // Item B: taxable=99.99, gst=5.00 (4.9995 rounded), total=104.99
  assert.equal(t.subtotal, 369.99);
  assert.equal(t.gstTotal, 53.6);
  assert.equal(t.grandTotal, 423.59);
  assert.equal(round2(t.cgst + t.sgst), t.gstTotal);
  // List: Item A 300+54=354.00, Item B 99.99+5.00=104.99 => 458.99; savings = 35.40
  assert.equal(t.listGrandTotal, 458.99);
  assert.equal(t.savings, 35.4);
});

test("calcOrderTotals ignores zero or negative negotiated rate overrides", () => {
  const items = [
    {
      id: 1,
      name_en: "Acid HCL",
      uom: "LTR",
      base_rate: 23,
      gst_percent: 18,
      quantity: 10,
      requested_rate: 10,
      final_negotiated_rate: null,
    },
  ];
  const t = calcOrderTotals(items, { 1: -50 });
  assert.equal(t.subtotal, 230);
  assert.equal(t.gstTotal, 41.4);
  assert.equal(t.grandTotal, 271.4);
});

test("listTotal matches per-line rounded GST calculation", () => {
  const q = {
    id: 1,
    status: "pending",
    total_amount: 0,
    business_name: null,
    delivery_address: "Jaipur",
    phone: "9876543210",
    customer_note: null,
    created_at: new Date().toISOString(),
    quote_items: [
      {
        id: 1,
        name_en: "Container",
        uom: "PCS",
        base_rate: 2.2,
        gst_percent: 18,
        quantity: 7,
        requested_rate: null,
        final_negotiated_rate: null,
      },
    ],
  };
  // taxable=15.40, gst=round2(2.772)=2.77, total=18.17
  assert.equal(listTotal(q), 18.17);
});

test("terminal and accepted statuses are locked and disallow invalid rollbacks", () => {
  for (const s of ["accepted", "dispatched", "declined", "cancelled"]) {
    assert.equal(isLocked(s), true, `expected locked: ${s}`);
  }
  assert.deepEqual(allowedTransitions.dispatched, ["dispatched"]);
  assert.deepEqual(allowedTransitions.declined, ["declined"]);
  assert.deepEqual(allowedTransitions.cancelled, ["cancelled"]);
  assert.equal(allowedTransitions.accepted.includes("pending"), false);
  assert.equal(allowedTransitions.pending.includes("dispatched"), false);
  assert.equal(allowedTransitions.pending.includes("accepted"), false);
  assert.equal(allowedTransitions.finalized.includes("accepted"), true);
});
