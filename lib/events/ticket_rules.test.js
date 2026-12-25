import test from "node:test";
import assert from "node:assert/strict";

import { ticketClosedLabel, ticketRulesProblem, ticketWindow } from "./ticket_rules.js";

const event = (rules) => ({ timezone: "America/New_York", tickets: [{ id: "t1", name: "GA", rules }] });
const problem = (rules, qty, now) => ticketRulesProblem(event(rules), [{ ticketId: "t1", name: "GA", qty }], new Date(now));

test("a sales window is read in the event's time zone", () => {
  const { opensAt, closesAt } = ticketWindow({ sales: { mode: "window", startAt: "2026-12-10T09:00", endAt: "2026-12-20T18:00" } }, "America/New_York");
  assert.equal(opensAt.toISOString(), "2026-12-10T14:00:00.000Z");
  assert.equal(closesAt.toISOString(), "2026-12-20T23:00:00.000Z");
  assert.deepEqual(ticketWindow({ sales: { mode: "always", endAt: "2020-01-01T00:00" } }, "UTC"), { opensAt: null, closesAt: null });
});

test("sales stop outside the window and start with a scheduled ticket", () => {
  const sales = { mode: "window", startAt: "2026-12-10T09:00", endAt: "2026-12-20T18:00" };
  assert.match(problem({ sales }, 1, "2026-12-09T00:00:00Z"), /isn't on sale yet/);
  assert.equal(problem({ sales }, 1, "2026-12-15T00:00:00Z"), "");
  assert.match(problem({ sales }, 1, "2026-12-21T00:00:00Z"), /have closed/);
  assert.match(problem({ visibility: "scheduled", onSaleAt: "2026-12-24T10:00" }, 1, "2026-12-20T00:00:00Z"), /isn't on sale yet/);
  assert.equal(problem({ visibility: "public", onSaleAt: "2026-12-24T10:00" }, 1, "2026-12-20T00:00:00Z"), "");
});

test("per-order minimum and maximum", () => {
  const now = "2026-12-15T00:00:00Z";
  assert.match(problem({ minPerOrder: 2 }, 1, now), /at least 2/);
  assert.match(problem({ maxPerOrder: 4 }, 5, now), /up to 4/);
  assert.equal(problem({ minPerOrder: 1, maxPerOrder: 0 }, 9, now), "");
  assert.equal(ticketRulesProblem(event(null), [{ ticketId: "t1", qty: 50 }]), "");
});

test("the card's label", () => {
  const t = { rules: { sales: { mode: "window", startAt: "2026-12-10T09:00" } } };
  assert.equal(ticketClosedLabel(t, { timezone: "UTC" }, new Date("2026-12-09T00:00:00Z")), "On sale 10 Dec, 9:00 AM");
});
