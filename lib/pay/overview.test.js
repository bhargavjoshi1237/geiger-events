import test from "node:test";
import assert from "node:assert/strict";

import { balanceView, methodsView, payoutView, scheduleText } from "./overview.js";

test("payouts and balances use each currency's own smallest unit", () => {
  assert.deepEqual(balanceView({ available: [{ amount: 1250, currency: "usd" }, { amount: 900, currency: "jpy" }] }), {
    available: [{ amount: 12.5, currency: "usd" }, { amount: 900, currency: "jpy" }],
    pending: [],
  });
  const view = payoutView({ id: "po_1", amount: 5000, currency: "eur", status: "paid", created: 0, arrival_date: 86400, destination: { bank_name: "N26", last4: "4242" } });
  assert.deepEqual([view.amount, view.to, view.arrivesAt], [50, "N26 •••• 4242", "1970-01-02T00:00:00.000Z"]);
  assert.equal(payoutView({ id: "po_2", amount: 1, currency: "usd", destination: "ba_1" }).to, "");
});

test("the schedule reads as a sentence", () => {
  assert.deepEqual(
    [{ interval: "daily" }, { interval: "weekly", weekly_anchor: "friday" }, { interval: "monthly", monthly_anchor: 21 }, { interval: "manual" }, null].map(scheduleText),
    ["Every day", "Every Friday", "Every month on the 21st", "Only when you ask Stripe for one", ""],
  );
});

test("a method counts as on only when Stripe can really offer it", () => {
  const pref = (value, available) => ({ available, display_preference: { value } });
  const own = { id: "a", is_default: true, active: true, card: pref("on", true), paypal: pref("on", true) };
  const ours = { id: "b", is_default: true, active: true, application: "ca_1", card: pref("on", true), klarna: pref("on", false), paypal: pref("off", true) };
  assert.deepEqual(methodsView([own, ours]).map((m) => [m.name, m.on]), [["Cards", true], ["Klarna", false], ["PayPal", false]]);
  assert.deepEqual(methodsView([]), []);
});
