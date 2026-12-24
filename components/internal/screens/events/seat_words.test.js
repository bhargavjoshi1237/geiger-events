import { test } from "node:test";
import assert from "node:assert/strict";

import { noteLines, restrictedNote } from "../../../../lib/seating/seat_rules.js";
import { chairWords, noteInLabel, offerNote } from "./seat_words.js";

const PILLAR = "Pillar on the left";
const chair = (seatLabel, extra = {}) => ({ id: `s${seatLabel}`, sectionId: "a", rowLabel: "F", seatLabel, kind: "standard", ...extra });
const blocked = (seatLabel, note) => chair(seatLabel, { kind: "obstructed", ...(note ? { note } : {}) });
const texts = (seats, sections) => noteLines(seats, sections).map((line) => line.text);

test("a chair without a note is just its state", () => {
  assert.deepEqual(chairWords(chair("1"), "available"), ["available"]);
  assert.deepEqual(chairWords(chair("1"), "unavailable"), ["not on sale"]);
  assert.deepEqual(chairWords(chair("1", { note: "  " }), "sold"), ["sold"]);
});

test("a note follows the state", () => {
  assert.deepEqual(chairWords(chair("1", { note: "Extra legroom" }), "available"), ["available", "Extra legroom"]);
  assert.deepEqual(chairWords(chair("1", { kind: "wheelchair", note: "By the ramp" }), "accessible"), ["accessible space", "By the ramp"]);
});

test("a restricted view is said once, whatever the state", () => {
  assert.deepEqual(chairWords(blocked("1", PILLAR), "restricted"), ["restricted view: Pillar on the left"]);
  assert.deepEqual(chairWords(blocked("1"), "restricted"), ["restricted view"]);
  assert.deepEqual(chairWords(blocked("1", PILLAR), "selected"), ["selected", "restricted view: Pillar on the left"]);
});

test("only the words the app adds are lowercased in a label", () => {
  assert.equal(noteInLabel(blocked("1", "Rail at eye level")), "restricted view: Rail at eye level");
  assert.equal(noteInLabel(chair("1", { note: "Extra legroom" })), "Extra legroom");
  assert.equal(noteInLabel(chair("1")), "");
});

test("nothing to say gives no lines", () => {
  assert.deepEqual(noteLines([]), []);
  assert.deepEqual(noteLines([chair("1"), chair("2")]), []);
});

test("a note every chosen chair has is said once, without the seats", () => {
  assert.deepEqual(noteLines([chair("1", { note: "Extra legroom" })]), [{ restricted: false, text: "Extra legroom" }]);
  assert.deepEqual(noteLines([blocked("1", PILLAR), blocked("2", PILLAR)]), [{ restricted: true, text: "Restricted view: Pillar on the left" }]);
});

test("different notes get a line each, restricted views first", () => {
  assert.deepEqual(noteLines([chair("1", { note: "Extra legroom" }), chair("2", { note: "Extra legroom" }), blocked("3", PILLAR), chair("4")]), [
    { restricted: true, text: "Restricted view: Pillar on the left (row F seat 3)" },
    { restricted: false, text: "Extra legroom (row F seats 1, 2)" },
  ]);
  assert.deepEqual(texts([blocked("3"), chair("4")]), ["Restricted view: row F seat 3"]);
});

test("rows are told apart, and sections when there are several", () => {
  const legroom = { note: "Extra legroom" };
  assert.deepEqual(texts([chair("1", legroom), chair("2", { ...legroom, rowLabel: "G" }), chair("3")]), ["Extra legroom (row F seat 1; row G seat 2)"]);
  assert.deepEqual(texts([chair("1", legroom), chair("1", { sectionId: "b" })], [{ id: "a", name: "A" }, { id: "b", name: "B" }]), [
    "Extra legroom (sec A row F seat 1)",
  ]);
});

test("the picker and the checkout word the same chairs the same way", () => {
  for (const seats of [[blocked("1", PILLAR)], [blocked("1"), chair("2")], [blocked("1", PILLAR), chair("2", { note: "Extra legroom" })]])
    assert.equal(texts(seats).join("; "), restrictedNote(seats));
});

test("an offer's note leaves 'Restricted view' to the badge and names seats when it's only some", () => {
  assert.equal(offerNote([]), "");
  assert.equal(offerNote([blocked("12")]), "");
  assert.equal(offerNote([blocked("12", PILLAR), blocked("13", PILLAR)]), PILLAR);
  assert.equal(offerNote([blocked("12", PILLAR), chair("13", { note: "Extra legroom" }), chair("14")]), "Pillar on the left (seat 12) · Extra legroom (seat 13)");
});
