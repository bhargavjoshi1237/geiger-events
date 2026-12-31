import test from "node:test";
import assert from "node:assert/strict";
import { statusCopy } from "./status_copy.js";

const event = { name: "Gala", timezone: "America/New_York" };
const place = (over = {}) => ({ state: "waiting", place: 3, ticket: "Adult", quantity: 2, amount: 40, currency: "cad", canHold: false, holdFirst: null, email: "ada@x.test", ...over });
const all = [
  place(), place({ holdFirst: 2 }), place({ canHold: true, holdFirst: 10, holdEnds: "2027-02-03T00:00:00Z" }), place({ place: null, amount: 0 }),
  place({ note: "charge_failed" }), place({ note: "hold_ended" }), place({ note: "released" }), place({ state: "held", holdUntil: "2027-02-03T00:00:00Z" }),
  place({ state: "taking" }), place({ state: "offered", offerUntil: "2027-02-03T00:00:00Z" }), place({ state: "lapsed" }), place({ state: "booked" }), place({ state: "left" }),
];

test("every state has a heading and a sentence, with nothing left blank", () => {
  for (const p of all) {
    const copy = statusCopy(p, event);
    assert.ok(copy.title && copy.text, p.state);
    assert.ok(!/undefined|null|NaN|—/.test(JSON.stringify([copy.title, copy.text, copy.action?.label ?? ""])), JSON.stringify(copy));
  }
});

test("only someone who may hold a card is asked to, with the amount on the button", () => {
  assert.equal(statusCopy(all[0], event).action, undefined);
  assert.deepEqual(statusCopy(all[2], event).action, { id: "hold", label: "Hold CA$40.00 On My Card", main: true });
  assert.match(statusCopy(all[2], event).text, /only charged if/);
  assert.match(statusCopy(all[1], event).text, /first 2 people/);
});

test("a held card says until when and that nothing was charged", () => {
  const copy = statusCopy(all[7], event);
  assert.match(copy.text, /Feb 2 · 7:00 PM/);
  assert.match(copy.text, /haven't been charged/);
  assert.equal(copy.action.id, "release");
  assert.equal(copy.canLeave, true);
});

test("a finished place can't be left", () => {
  for (const p of [all[8], all[11], all[12]]) assert.ok(!statusCopy(p, event).canLeave, p.state);
});
