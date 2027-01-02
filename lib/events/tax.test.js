import test from "node:test";
import assert from "node:assert/strict";

import { computeTax, shareOut, taxFor, taxInRefund, taxProblem } from "./tax.js";

const rate = (over) => ({ id: "vat", name: "VAT", percent: 20, tickets: true, addons: true, memberships: false, ...over });

test("tax on top is rounded once per rate over the whole order", () => {
  const tax = taxFor({ enabled: true, rates: [rate(), rate({ id: "city", name: "City", percent: 8.875, addons: false })] });
  const out = computeTax(tax, { tickets: 1999, addons: 501 });
  assert.deepEqual(out.lines.map((l) => [l.name, l.base, l.amount]), [["VAT", 2500, 500], ["City", 1999, 177]]);
  assert.equal(out.added, 677);
});

test("tax inside the price is worked out of it and adds nothing", () => {
  const tax = taxFor({ enabled: true, inclusive: true, rates: [rate({ percent: 5 }), rate({ id: "b", percent: 7 })] });
  const out = computeTax(tax, { tickets: 11200 });
  assert.deepEqual([out.lines.map((l) => l.amount), out.amount, out.added], [[500, 700], 1200, 0]);
});

test("an event's own choice of rates wins, and an empty one means no tax", () => {
  const config = { enabled: true, rates: [rate(), rate({ id: "b", percent: 5 })] };
  assert.deepEqual(taxFor(config, ["b"]).rates.map((r) => r.id), ["b"]);
  assert.equal(taxFor(config, []).rates.length, 0);
  assert.equal(taxFor({ ...config, enabled: false }).rates.length, 0);
});

test("refunds in any number of parts return exactly the tax charged", () => {
  for (const parts of [[10000], [3333, 3333, 3334], [1, 9999], [2500, 2500, 2500, 2500]]) {
    let before = 0;
    const returned = parts.map((amount) => {
      const tax = taxInRefund({ tax: 1667, total: 10000, refundedBefore: before, amount });
      before += amount;
      return tax;
    });
    assert.equal(returned.reduce((a, b) => a + b, 0), 1667);
    assert.ok(returned.every((n) => n >= 0));
  }
});

test("sharing an amount loses nothing", () => {
  assert.deepEqual(shareOut(101, [1, 1, 1]), [34, 34, 33]);
  assert.deepEqual(shareOut(5, [0, 0]), [0, 0]);
});

test("rates that can't be charged are refused with a reason", () => {
  assert.match(taxProblem({ enabled: true, rates: [] }), /at least one/);
  assert.match(taxProblem({ rates: [rate({ percent: 140 })] }), /between 0 and 100/);
  assert.match(taxProblem({ rates: [rate({ name: " " })] }), /name/);
  assert.equal(taxProblem({ enabled: true, rates: [rate()] }), "");
});
