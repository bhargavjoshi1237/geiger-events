import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
registerHooks({ resolve: (s, c, next) => (s.startsWith("@/") ? next(new URL(`${s.slice(2)}.js`, root).href, c) : next(s, c)) });
const { orderBreakdown } = await import("./breakdown.js");

const offerings = [{ offering: "Meal", choices: [{ label: "Fish", price: 12 }], price: 12 }];
const purchasables = [{ id: "shirt", name: "T-shirt", quantity: 2, unitPrice: 5, total: 10 }];
const row = (metadata, more = {}) => ({ quantity: 3, ticket_name: "Adult", ticket_price: 20, total: 126, metadata: { tierId: "a", ...metadata }, ...more });
const read = (r) => orderBreakdown(r).items.map((i) => [i.label, i.qty, i.amount]);

test("an order with offerings and purchasables names and prices both", () => {
  assert.deepEqual(read(row({ offerings, purchasables, listed: { tickets: 60, addons: 66 } })), [["Adult", 3, 60], ["Meal: Fish", 3, 36], ["T-shirt", 6, 30]]);
});

test("a time slot's own price is the rest of the add-ons", () => {
  const order = row({ offerings, slot: { id: "s", label: "Early" }, listed: { tickets: 60, addons: 51 } }, { total: 111 });
  assert.deepEqual(read(order), [["Adult", 3, 60], ["Meal: Fish", 3, 36], ["Time slot: Early", undefined, 15]]);
});

test("a free choice is still on the receipt", () => {
  const free = [{ offering: "Meal", choices: [{ label: "Soup", price: 0 }], price: 0 }];
  assert.deepEqual(read(row({ offerings: free, listed: { tickets: 60, addons: 0 } }, { total: 60 })), [["Adult", 3, 60], ["Meal: Soup", 3, 0]]);
});

test("saved prices that don't add up become one line, and older orders keep one line for the tickets", () => {
  assert.deepEqual(read(row({ offerings, purchasables, listed: { tickets: 60, addons: 40 } }, { total: 100 })), [["Adult", 3, 60], ["Meal: Fish, T-shirt", undefined, 40]]);
  assert.deepEqual(read(row({ offerings }, { total: 96 })), [["3 × Adult", undefined, 96]]);
});
