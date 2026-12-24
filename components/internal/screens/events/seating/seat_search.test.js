import { test } from "node:test";
import assert from "node:assert/strict";

import { buildSeatSearch, findSeats } from "./seat_search.js";
import { buildSeatIndex, seatName } from "./selection.js";

const sections = [{ id: "o", name: "Orchestra" }, { id: "u", name: "Upper Orchestra" }, { id: "101", name: "Section 101" }];
const place = (sectionId, rowLabel, seatLabel) => ({ id: `${sectionId}/${rowLabel}/${seatLabel}`, sectionId, rowLabel, seatLabel });
const seats = [place("o", "F", "12"), place("o", "F", "1"), place("u", "F", "12"), place("101", "F", "12"), place("101", "4", "12"), place("101", "41", "2")];
const index = buildSeatIndex({ sections, seats });
const search = buildSeatSearch(index, [
  { seatId: "o/F/1", status: "sold", attendeeName: "", attendeeEmail: "", order: { name: "Zoë Marsh", email: "zoe@example.com" } },
  { seatId: "u/F/12", status: "comp", attendeeName: "Sam Fox", attendeeEmail: "sam@example.com" },
  { seatId: "101/4/12", status: "blocked", attendeeName: "example" },
  { seatId: "o/F/12", status: "sold", attendeeName: "Ann Lee" },
  { seatId: "o/F/1", status: "sold", attendeeName: "Ann Lee" },
]);
const find = (query, limit) => findSeats(search, query, limit).seats.map((seat) => seatName(index, seat));

test("a seat is found however it's typed", () => {
  for (const query of ["Orchestra F12", "orchestra f 12", "Orchestra, row F, seat 12", "ORCH F-12"]) assert.equal(find(query)[0], "Orchestra F12", query);
  assert.deepEqual(find("section 101 F12"), ["Section 101 F12"]);
  assert.deepEqual(find("101 4-12"), ["Section 101 4-12"]);
});

test("the section typed in full comes first, and no section lists them all", () => {
  assert.deepEqual(find("orchestra f12"), ["Orchestra F12", "Upper Orchestra F12"]);
  assert.deepEqual(find("F12"), ["Orchestra F12", "Section 101 F12", "Upper Orchestra F12"]);
});

test("people are found by part of a name or email, on the order too", () => {
  assert.deepEqual(find("zoë"), ["Orchestra F1"]);
  assert.deepEqual(find("SAM@ex"), ["Upper Orchestra F12"]);
  assert.deepEqual(find("ann"), ["Orchestra F1", "Orchestra F12"]);
  assert.deepEqual(find("example"), ["Orchestra F1", "Upper Orchestra F12"]);
});

test("nothing typed finds nothing, and a long list says how many more", () => {
  assert.deepEqual(findSeats(search, "  "), { seats: [], more: 0 });
  assert.equal(findSeats(search, "F12", 2).more, 1);
});
