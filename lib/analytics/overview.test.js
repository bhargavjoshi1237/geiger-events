import assert from "node:assert/strict";
import { test } from "node:test";

import { headline, sellThrough, showedUp, ticketMix, topEvents, trendChoices, trendSeries, waiting } from "./overview.js";

const event = (id, fields) => ({ id, name: id, status: "On Sale", capacity: 0, tickets: 0, week: 0, expected: 0, came: 0, arrived: 0, upcoming: true, started: false, money: [], ...fields });
const data = {
  signups: 40, expected: 30, arrived: 12, refunds: 1, disputes: 0, waitlist: { people: 3, events: 2 },
  money: [{ currency: "gbp", gross: 900, net: 800 }, { currency: "jpy", gross: 90000, net: 90000 }],
  spans: { now: { signups: 20, rsvps: 4, arrived: 6, money: [{ currency: "gbp", net: 300 }] }, before: { signups: 10, rsvps: 0, arrived: 3, money: [{ currency: "jpy", net: 9 }] } },
  weeks: ["2026-12-07", "2026-12-14"],
  trend: [
    { event: "a", week: "2026-12-14", kind: "revenue", currency: "gbp", value: 300.1 },
    { event: "b", week: "2026-12-14", kind: "revenue", currency: "jpy", value: 90000 },
    { event: "a", week: "2026-12-07", kind: "tickets", currency: "", value: 3 },
    { event: "b", week: "2026-12-07", kind: "tickets", currency: "", value: 4 },
  ],
  mix: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ event: n % 2 ? "a" : "b", name: `T${n}`, tickets: n })),
  events: [
    event("a", { capacity: 100, tickets: 92, started: true, expected: 20, came: 10, arrived: 12, money: [{ currency: "gbp", net: 800 }] }),
    event("b", { tickets: 5, expected: 10, money: [{ currency: "jpy", net: 90000 }] }),
    event("c", { status: "Draft", money: [] }),
  ],
};

test("revenue is drawn, compared and ranked one currency at a time", () => {
  assert.deepEqual(trendChoices(data).map((c) => c.label), ["RSVPs", "Tickets sold", "Revenue (GBP)", "Revenue (JPY)"]);
  assert.deepEqual(trendSeries(data, "revenue:gbp").map((w) => w.value), [0, 300.1]);
  assert.deepEqual(trendSeries(data, "tickets", ["b"]).map((w) => w.value), [4, 0]);
  const revenue = headline(data)[1];
  assert.equal(revenue.value, "£800 + ¥90,000");
  assert.equal(revenue.delta, undefined);
  assert.deepEqual(topEvents(data, [], "revenue").map((e) => e.id), ["a", "b", "c"]);
});

test("rates only count events they can be true for", () => {
  assert.deepEqual(sellThrough(data, []), { pct: 92, footnote: "92 of 100 seats sold" });
  assert.equal(sellThrough(data, ["b"]).footnote, "No event here has a capacity set");
  assert.deepEqual(showedUp(data, []), { pct: 50, footnote: "10 of 20 expected guests came" });
  assert.equal(showedUp(data, ["b"]).footnote, "Nobody has checked in yet");
});

test("small ticket types join as Other and the to-do counts are real", () => {
  const mix = ticketMix(data, []);
  assert.deepEqual([mix.length, mix[0].label, mix.at(-1)], [6, "T7", { key: "other", label: "Other", value: 3 }]);
  assert.deepEqual(waiting(data), { refunds: 1, disputes: 0, waitlist: 3, waitlistEvents: 2, capacity: 1, drafts: 1 });
});

test("a project with nothing in it is all zeros", () => {
  assert.deepEqual([headline(null)[0].value, trendSeries(null, "rsvps"), ticketMix(null), topEvents(null, [], "revenue")], ["0", [], [], []]);
});
