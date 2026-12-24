import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { forgetKeptSeats, keepSeats, keptSeats } from "./kept_seats.js";

const later = () => new Date(Date.now() + 60_000).toISOString();
const picked = (extra = {}) => ({
  seatIds: ["a1", "a2"],
  seatTickets: { a1: "1", a2: "2" },
  sections: [{ id: "s", name: "Stalls", layout: { rows: 40 } }],
  expiresAt: later(),
  ...extra,
});

beforeEach(() => {
  const store = new Map();
  globalThis.window = {
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
  };
});

test("a buyer back from paying finds their seats and the ticket for each", () => {
  keepSeats("event", picked());
  const kept = keptSeats("event");
  assert.deepEqual(kept.seatTickets, { a1: "1", a2: "2" });
  assert.deepEqual(kept.sections, [{ id: "s", name: "Stalls" }]);
  forgetKeptSeats();
  assert.equal(keptSeats("event"), null);
});

test("another event's seats, or ones whose hold has ended, don't come back", () => {
  keepSeats("event", picked());
  assert.equal(keptSeats("other"), null);
  keepSeats("event", picked({ expiresAt: new Date(Date.now() - 1000).toISOString() }));
  assert.equal(keptSeats("event"), null);
});

test("a browser that refuses storage just starts again", () => {
  globalThis.window = {
    get sessionStorage() {
      throw new Error("blocked");
    },
  };
  keepSeats("event", picked());
  assert.equal(keptSeats("event"), null);
  forgetKeptSeats();
});
