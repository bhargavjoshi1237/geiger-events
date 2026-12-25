import test from "node:test";
import assert from "node:assert/strict";

import { applySaleDefaults } from "./sale_defaults.js";
import { currentPrice, quantityChange } from "./dynamic_pricing.js";
import { earlybirdReduction, earlybirdTakesCodes } from "./earlybird.js";
import { eventBundles } from "./bundles.js";
import { buyablePackage, sellablePackages } from "./packages.js";
import { accessProblem, hasStock } from "./sale_checks.js";
import { ticketRulesProblem } from "./ticket_rules.js";
import { groupConfig, isGroupQty } from "./group.js";

const now = new Date("2026-06-01T12:00:00Z");
const base = (over = {}) => ({ id: "e", date: "2026-07-01", time: "6:00 PM", timezone: "UTC", tickets: [{ id: "a", name: "Adult", price: 100, qty: 100, ticketTypeId: "t1" }], ...over });
const apply = (event, settings = {}, records = {}, extra = {}) => applySaleDefaults(event, { settings, records, ...extra }, { now });

test("the project's early bird counts until the event decides for itself", () => {
  const settings = { earlybird: { enabled: true, defaultPercent: 20, defaultCutoffDays: 10, stackable: false } };
  const event = apply(base(), settings);
  assert.equal(earlybirdReduction(event, 100, now), 20);
  assert.equal(earlybirdReduction(event, 100, new Date("2026-06-25T00:00:00Z")), 0);
  assert.equal(earlybirdTakesCodes(event, now), false);
  assert.equal(earlybirdReduction(apply(base({ ticketRules: { earlybird: false } }), settings), 100, now), 0);
  const own = apply(base({ ticketRules: { earlybird: true }, earlybird: { mode: "percent", percent: 5 } }), settings);
  assert.equal(earlybirdReduction(own, 100, now), 5);
});

test("group terms come from the project, field by field", () => {
  const event = apply(base(), { group_purchase: { enabled: true, minSeats: 6, defaultDiscountPercent: 12, requireApproval: true } });
  assert.deepEqual([isGroupQty(event, "a", 5), isGroupQty(event, "a", 6)], [false, true]);
  assert.deepEqual([groupConfig(event).discountPercent, groupConfig(event).requireApproval], [12, true]);
});

test("a ticket type's window, limits and code apply to its tickets", () => {
  const type = (config) => ({ ticket_type: [{ id: "t1", config }] });
  const event = apply(base(), {}, type({ sales: { mode: "window", startAt: "2026-06-10T09:00", endAt: "" }, minPerOrder: 2, maxPerOrder: 4 }));
  const line = (qty) => [{ ticketId: "a", name: "Adult", qty }];
  assert.match(ticketRulesProblem(event, line(2), now), /isn't on sale yet/);
  assert.equal(ticketRulesProblem(event, line(2), now, { headStartHours: 24 * 10 }), "");
  const later = new Date("2026-06-11T00:00:00Z");
  assert.match(ticketRulesProblem(event, line(1), later), /at least 2/);
  assert.match(ticketRulesProblem(event, line(5), later), /up to 4/);

  const gated = apply(base(), { access_code: { caseSensitive: true } }, type({ accessCode: { enabled: true, code: "Vip" } }));
  assert.equal(accessProblem(gated, ["a"], "Vip"), "");
  assert.notEqual(accessProblem(gated, ["a"], "VIP"), "");
  // The page's copy never has the code, but still knows the ticket is locked.
  const shown = apply(base(), {}, type({ accessCode: { enabled: true, hasCode: true } }));
  assert.notEqual(accessProblem(shown, ["a"], ""), "");
});

test("a project bundle sells only where every ticket type is on sale", () => {
  const records = { bundle: [{ id: "b", name: "Pair", config: { pricingMode: "fixed", price: 150, items: [{ ticketTypeId: "t1", qty: 2 }] } }, { id: "c", name: "No", config: { items: [{ ticketTypeId: "zz", qty: 1 }] } }] };
  assert.deepEqual(eventBundles(apply(base(), {}, records)).map((b) => [b.id, b.price]), [["project-b", 150]]);
  assert.equal(eventBundles(apply(base({ ticketRules: { bundles: false } }), {}, records)).length, 0);
});

test("prices move with sales and dates, inside their limits", () => {
  const records = { pricing_rule: [{ id: "d", kind: "demand", config: { threshold: 50, bump: 10, ceiling: 105 } }, { id: "t", kind: "time", config: { trigger: "days_before", daysBefore: 7, direction: "decrease", adjustment: "flat", value: 30 } }] };
  assert.equal(apply(base({ ticketSold: { a: 10 } }), {}, records).tickets[0].price, 100);
  const busy = apply(base({ ticketSold: { a: 50 } }), {}, records);
  assert.deepEqual([busy.tickets[0].price, busy.tickets[0].basePrice], [105, 100]);
  assert.equal(currentPrice(busy, { id: "a", price: 100, qty: 100 }, new Date("2026-06-28T00:00:00Z")), 75);
  assert.equal(currentPrice(busy, { id: "a", price: 0, qty: 100 }, now), 0);
  assert.equal(quantityChange({ pricingRules: [{ kind: "quantity", config: { minQty: 2, applyPer: "order", direction: "decrease", adjustment: "percent", value: 10 } }] }, { qty: 2, ticketSubtotal: 99.99 }), -10);
});

test("the event's own currency and switches win over the project's", () => {
  const settings = { currency: { base: "EUR" }, payment_plan: { enabled: true, installments: 3 }, transfer: { enabled: false, deadlineDays: 4 } };
  assert.equal(apply(base(), settings).payments.currency, "eur");
  assert.equal(apply(base({ payments: { currency: "gbp" } }), settings).payments.currency, "gbp");
  const event = apply(base({ ticketRules: { paymentPlan: false, transfer: true } }), settings);
  assert.deepEqual([event.paymentPlan.enabled, event.transferSettings.enabled, event.transferSettings.deadlineDays], [false, true, 4]);
});

test("packages stop selling when the project switches them off, and the page shows what is left", () => {
  const event = { packages: { items: [{ id: "vip", name: "VIP", stock: 5, mode: "buy" }] }, packagesPage: { enabled: true }, ticketSold: { vip: 3 } };
  const on = applySaleDefaults(event, { packagesOn: true });
  assert.equal(sellablePackages(on)[0].stock, 2);
  assert.equal(hasStock(on, { ticketId: "vip", qty: 2 }), true);
  assert.equal(hasStock(on, { ticketId: "vip", qty: 3 }), false);
  assert.equal(buyablePackage(on, "vip").id, "vip");
  assert.equal(buyablePackage(applySaleDefaults(event, { packagesOn: false }), "vip"), null);
});
