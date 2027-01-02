import assert from "node:assert/strict";
import { test } from "node:test";

import { addonsLine, bundleLine, orderExtras, packageIds } from "./extras.js";

const order = {
  quantity: 2,
  lines: [{ ticketId: "pkg-1" }, { ticketId: "abc" }, { ticketId: null }],
  offerings: [{ offering: "Meal", type: "single", choices: [{ label: "Fish", price: 10 }] }],
  purchasables: [{ id: "p", name: "T-shirt", pickType: "quantity", quantity: 3, price: 20, total: 60 }, { id: "q", name: "Parking", pickType: "toggle", quantity: 1, price: 0, total: 0 }],
  slot: { id: "s", label: "Morning tour", band: "morning", start: "2027-03-01T09:00", priceDelta: 5 },
  bundle: { id: "b", name: "Weekend", items: [{ name: "Day 1", qty: 1 }, { name: "Day 2", qty: 2 }] },
};

test("choices and add-ons count once for every ticket", () => {
  assert.deepEqual(orderExtras(order).addons, [
    { name: "Meal: Fish", quantity: 2, amount: 20 },
    { name: "T-shirt", quantity: 6, amount: 120 },
    { name: "Parking", quantity: 2, amount: 0 },
  ]);
  assert.equal(addonsLine(order), "Meal: Fish × 2; T-shirt × 6; Parking × 2");
});

test("the time slot and what a bundle holds are kept apart", () => {
  const { slot, bundle } = orderExtras(order);
  assert.deepEqual(slot, { label: "Morning tour", start: "2027-03-01T09:00" });
  assert.equal(bundle.items.length, 2);
  assert.equal(bundleLine(order), "Weekend (1 × Day 1, 2 × Day 2)");
  const unnamed = { bundle: { name: "Pair", items: [{ ticketId: "abc", qty: 2 }, { ticketId: "gone", qty: 1 }] } };
  assert.equal(bundleLine(unnamed, new Map([["abc", "Adult"]])), "Pair (2 × Adult, 1 × Ticket)");
});

test("only package tickets count as packages", () => {
  assert.deepEqual(packageIds(order), ["pkg-1"]);
});

test("a plain order holds nothing extra", () => {
  assert.deepEqual(orderExtras({ quantity: 1, lines: [] }), { slot: null, bundle: null, addons: [] });
  assert.deepEqual(orderExtras(null), { slot: null, bundle: null, addons: [] });
  assert.equal(addonsLine({}) + bundleLine({}), "");
});
