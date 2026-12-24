import { test } from "node:test";
import assert from "node:assert/strict";

import { deleteMapText, deleteSectionsText, describeSeats, listNames, nameSections } from "./seat_map_words.js";

const row = (rowLabel, ...labels) => labels.map((seatLabel) => ({ rowLabel, seatLabel }));

test("chosen chairs are named by row, with runs closed up", () => {
  assert.equal(describeSeats(row("C", "4", "5", "6", "7", "8")), "Row C, seats 4 to 8");
  assert.equal(describeSeats(row("C", "4")), "Row C, seat 4");
  assert.equal(describeSeats(row("C", "10", "9", "1", "2", "3", "x")), "Row C, seats 1 to 3, 9, 10, x");
  assert.equal(describeSeats([...row("D", "1"), ...row("C", "1", "2")]), "Row C, seats 1, 2; row D, seat 1");
  assert.equal(describeSeats(row("", "1")), "Seat 1");
  assert.equal(describeSeats(["A", "B", "C", "D"].flatMap((r) => row(r, "1", "2"))), "8 seats in 4 rows");
});

test("a long list of names is cut after five", () => {
  assert.equal(listNames(["Gala"]), "Gala");
  assert.equal(listNames(["Gala", "Quiz", "Expo"]), "Gala, Quiz and Expo");
  assert.equal(listNames(["1", "2", "3", "4", "5", "6", "7", "8"]), "1, 2, 3, 4, 5 and 3 more");
});

test("deleting a map says which events lose their seats", () => {
  assert.match(deleteMapText([]), /^No event sells from it/);
  assert.match(deleteMapText([{ name: "Gala" }]), /^Gala sells from it, and will have no seats/);
  assert.match(deleteMapText([{ name: "Gala" }, { name: "" }]), /^2 events sell from it: Gala and Untitled event\. They will have no seats/);
});

test("deleting sections says what goes and that it can be undone for now", () => {
  assert.equal(
    deleteSectionsText(1, 1200),
    "This also deletes its 1,200 seats. It disappears from every event that uses this map. You can undo it until you leave this page.",
  );
  assert.match(deleteSectionsText(3, 1), /^This also deletes their 1 seat\. They disappear/);
  assert.match(deleteSectionsText(1, 0), /^It disappears/);
  assert.equal(nameSections([{ name: "Orchestra" }]), "Orchestra");
  assert.equal(nameSections([{}, {}, {}]), "3 sections");
});
