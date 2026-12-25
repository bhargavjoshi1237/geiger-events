import { test } from "node:test";
import assert from "node:assert/strict";

import { assignSections, placesText, sectionNames, sectionTickets } from "./section_tickets.js";

const sections = [
  { id: "s102", name: "102" },
  { id: "s101", name: "101" },
  { id: "s103", name: "103" },
  { id: "pit", name: "Pit", kind: "ga", capacity: 300 },
];
const seats = ["s101", "s102", "s103"].flatMap((sectionId) => [1, 2].map((n) => ({ id: `${sectionId}-${n}`, sectionId, rowLabel: "A", seatLabel: String(n), kind: "standard" })));
const tickets = [{ id: 1, name: "Lower" }, { id: "2", name: "Floor" }, { id: "3", name: "Parking" }];
const levels = [{ id: "gold", name: "Gold", ticketIds: ["2"] }];
const read = (sectionTiers, extra = {}) => sectionTickets({ sections, seats, tickets, seating: { sectionTiers, levels }, ...extra });
const names = (list) => list.map((s) => s.name);

test("each ticket lists its sections and places, and the rest are left out", () => {
  const { rows, unused, unsold } = read({ s101: "1", s102: 1, pit: "2" });
  assert.deepEqual(rows.map((r) => [r.ticket.name, names(r.sections), r.chairs, r.standing]), [["Lower", ["101", "102"], 4, 0], ["Floor", ["Pit"], 0, 300]]);
  assert.deepEqual(names(unused), ["Parking"]);
  assert.deepEqual(names(unsold), ["103"]);
});

test("a section whose seats are all in price levels is on sale without a ticket", () => {
  const paint = [{ sectionId: "s103", rowLabel: null, seatId: null, levelId: "gold" }];
  assert.deepEqual(names(read({ s101: 1, s102: 1, pit: "2" }, { paint }).unsold), []);
  const half = [{ sectionId: "s103", rowLabel: "A", seatId: "s103-1", levelId: "gold" }];
  assert.deepEqual(names(read({ s101: 1, s102: 1, pit: "2" }, { paint: half }).unsold), ["103"]);
});

test("a deleted ticket counts as no ticket, and house seats aren't for sale", () => {
  assert.deepEqual(names(read({ s101: "gone", s102: 1, s103: 1, pit: "2" }).unsold), ["101"]);
  const house = seats.map((seat) => (seat.sectionId === "s101" ? { ...seat, kind: "house" } : seat));
  assert.deepEqual(names(read({ s102: 1, s103: 1, pit: "2" }, { seats: house }).unsold), []);
});

test("choosing sections takes them from other tickets and frees the ones left out", () => {
  const sectionTiers = { s101: 1, s102: 1, pit: "2", elsewhere: 1 };
  assert.deepEqual(assignSections({ sectionTiers, sections, ticket: tickets[0], chosen: new Set(["s102", "pit"]) }), { s102: 1, pit: 1, elsewhere: 1 });
  assert.deepEqual(sectionTiers, { s101: 1, s102: 1, pit: "2", elsewhere: 1 });
});

test("numbered neighbours read as a run", () => {
  const list = (...all) => sectionNames(all.map((name) => ({ name })));
  assert.equal(list("103", "101", "102", "110", "Balcony"), "101 to 103, 110, Balcony");
  assert.equal(list("Block 9", "Block 10", "Block 11"), "Block 9 to Block 11");
  assert.equal(list("1", "2"), "1, 2");
  assert.equal(list("A1", "B2", "C3"), "A1, B2, C3");
});

test("places are counted as seats, standing or both", () => {
  assert.equal(placesText({ chairs: 2400 }), "2,400 seats");
  assert.equal(placesText({ standing: 300 }), "300 standing");
  assert.equal(placesText({ chairs: 1, standing: 300 }), "1 seat and 300 standing");
  assert.equal(placesText({}), "0 seats");
});
