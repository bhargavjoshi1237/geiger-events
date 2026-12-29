import test from "node:test";
import assert from "node:assert/strict";

import { rebase, same } from "./rebase.js";

const ga = { id: "t1", name: "General", price: 25, qty: 200 };
const vip = { id: "t2", name: "VIP", price: 80, qty: 20 };

test("values are the same whatever the order of their keys", () => {
  assert.equal(same({ a: 1, b: [{ c: 2 }] }, { b: [{ c: 2 }], a: 1 }), true);
  assert.equal(same({ a: 1, b: undefined }, { a: 1 }), true);
  assert.equal(same({ a: 1 }, { a: 2 }), false);
  assert.equal(same([1], { 0: 1 }), false);
  assert.equal(same(null, {}), false);
});

test("whoever changed something keeps it, and the one typing wins a tie", () => {
  assert.equal(rebase("old", "old", "stored"), "stored");
  assert.equal(rebase("old", "typed", "old"), "typed");
  assert.equal(rebase("old", "typed", "stored"), "typed");
  assert.deepEqual(rebase({ room: "", ends: "" }, { room: "Hall 2", ends: "" }, { room: "", ends: "22:00" }), { room: "Hall 2", ends: "22:00" });
  assert.deepEqual(rebase({ a: 1, b: 2 }, { a: 1, b: 3 }, { b: 2 }), { b: 3 });
});

test("saving a ticket's name doesn't bring its old price back", () => {
  assert.deepEqual(rebase([ga, vip], [{ ...ga, name: "Standard" }, vip], [{ ...ga, price: 20 }, vip]), [{ ...ga, name: "Standard", price: 20 }, vip]);
});

test("added items stay from both sides, removed ones stay gone", () => {
  const [mine, theirs] = [{ id: "t3", name: "Student" }, { id: "t4", name: "Group" }];
  assert.deepEqual(rebase([ga, vip], [ga, vip, mine], [ga, vip, theirs]), [ga, vip, theirs, mine]);
  assert.deepEqual(rebase([ga, vip], [ga], [{ ...ga, price: 20 }, vip]), [{ ...ga, price: 20 }]);
  assert.deepEqual(rebase([ga, vip], [{ ...ga, qty: 1 }, vip], [ga]), [{ ...ga, qty: 1 }]);
  // Someone who just saved a ticket keeps it, even if it was removed meanwhile.
  assert.deepEqual(rebase([ga, vip], [ga, { ...vip, qty: 5 }], [ga]), [ga, { ...vip, qty: 5 }]);
});

test("an empty field a form filled in doesn't clear what was added meanwhile", () => {
  assert.deepEqual(rebase([ga], [{ ...ga, name: "Standard", description: "", discountIds: [] }], [{ ...ga, description: "Standing" }]), [{ ...ga, name: "Standard", description: "Standing", discountIds: [] }]);
  assert.deepEqual(rebase({ note: "Old" }, { note: "" }, { note: "Old", title: "New" }), { note: "", title: "New" });
});

test("a new order made by hand is kept", () => {
  assert.deepEqual(rebase([ga, vip], [vip, ga], [{ ...ga, price: 20 }, vip]), [vip, { ...ga, price: 20 }]);
});

test("lists without ids go to the one typing", () => {
  assert.deepEqual(rebase(["a", "b"], ["a", "c"], ["a", "b", "d"]), ["a", "c"]);
});
