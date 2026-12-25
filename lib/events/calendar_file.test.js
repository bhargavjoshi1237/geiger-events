import test from "node:test";
import assert from "node:assert/strict";

import { eventCalendar } from "./calendar_file.js";

const urlOf = (id) => `https://x.io/e/${id}`;
const row = { id: "e1", name: "Gala, night; one", status: "On Sale", type: "In-person", event_date: "2026-07-01", event_time: "19:00", timezone: "Europe/London", venue: "Hall", city: "Leeds", metadata: { endTime: "22:30" } };

test("a timed event is written in UTC with its end", () => {
  const ics = eventCalendar([row], { urlOf });
  assert.match(ics, /DTSTART:20260701T180000Z\r\nDTEND:20260701T213000Z/);
  assert.match(ics, /SUMMARY:Gala\\, night\\; one/);
  assert.match(ics, /LOCATION:Hall\\, Leeds/);
});

test("a date without a time is an all-day entry through its last day", () => {
  const ics = eventCalendar([{ ...row, event_time: null, metadata: { endDate: "2026-07-03" } }], { urlOf });
  assert.match(ics, /DTSTART;VALUE=DATE:20260701\r\nDTEND;VALUE=DATE:20260704/);
});

test("long lines fold, undated events are left out and cancellations say so", () => {
  const ics = eventCalendar([{ ...row, summary: "é".repeat(200), status: "Cancelled" }, { ...row, id: "e2", event_date: null }], { name: "Wall", urlOf });
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 1);
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /X-WR-CALNAME:Wall/);
});
