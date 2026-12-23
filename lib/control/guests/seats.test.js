import test from "node:test";
import assert from "node:assert/strict";

import { fakeDb } from "../testing/fake_db.js";
import { guestViews } from "./seats.js";

const seat = (id, email, label, extra = {}) => ({
  id, event_id: "e", attendee_email: email, released_at: null,
  seat: { row_label: "F", seat_label: label, section: { name: "A" } }, ...extra,
});
const rows = [
  { id: "1", name: "Ada", email: "Ada@x.io" },
  { id: "2", name: "Bo", email: "bo@x.io" },
  { id: "3", name: "No email", email: null },
];

test("guests carry the live seats bought under their email, whatever its case", async () => {
  const db = fakeDb({
    tables: {
      seat_assignments: [
        seat("s2", "ada@x.io", "13"),
        seat("s1", "Ada@x.io", "12"),
        seat("s3", "ada@x.io", "14", { released_at: "2026-12-01T00:00:00Z" }),
        seat("s4", "ada@x.io", "15", { event_id: "other" }),
      ],
    },
  });
  const [ada, bo, none] = await guestViews(db, "e", rows, (r) => r.id === "2");
  assert.equal(ada.seatLabel, "Sec A · Row F · Seats 12, 13");
  assert.equal(ada.seats.length, 2);
  assert.equal(ada.checkedIn, false);
  assert.deepEqual([bo.seats, bo.seatLabel, bo.checkedIn], [[], "", true]);
  assert.deepEqual([none.seats, none.seatLabel], [[], ""]);
});

test("a failed seat read still returns the guests", async (t) => {
  t.mock.method(console, "error", () => {});
  const guests = await guestViews(fakeDb({ errors: { seat_assignments: { message: "down" } } }), "e", rows);
  assert.deepEqual(guests.map((g) => g.seatLabel), ["", "", ""]);
});
