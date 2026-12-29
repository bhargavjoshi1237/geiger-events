import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { openItems, readPath, syncCheck } from "../draft_check.js";
import { dayGap, moveDate, showDate } from "./dates.js";
import { PLACES } from "./places.js";
import { nextName, planReuse, priceText } from "./plan.js";

const event = { id: "old", name: "Summer Gala 2026", date: "2026-06-13", summary: "Back for 2026 at the Old Mill." };
const metadata = {
  payments: { currency: "gbp" },
  location: { ends: "2026-06-14T01:00", doorsOpen: "18:30" },
  rsvp: { deadline: "2026-06-01" },
  tickets: [
    { id: "t1", name: "Standard", price: 25, qty: 200, releases: [{ id: "r1", startAt: "2026-03-01T09:00", endAt: "2026-04-01T09:00" }] },
    { id: "t2", name: "Volunteer", price: 0, qty: 20 },
  ],
  faq: [{ id: "f1", q: "Where do I park?", a: "See https://oldmill.example/parking." }, { id: "f2", q: "When is it?", a: "Saturday 13th June, from 7pm." }],
  guests: [{ id: "g1", name: "Ana Diaz", image: "https://cdn.example/ana.jpg" }],
  accessCodes: [{ id: "c1", code: "PRESS" }, { id: "c2", code: "CREW" }],
  sponsorship: { spots: [{ id: "s1", name: "Gold", price: 500, fills: [{ id: "x", amount: 450, sponsor: { name: "Acme", website: "https://acme.example" } }] }] },
  map: { photo: { url: "https://cdn.example/mill", fetchedAt: "2026-02-02T10:00:00Z" } },
};
const plan = (options) => planReuse({ event, metadata }, { now: "2026-12-29T10:00:00.000Z", ...options });
const inGroup = (check, group) => check.items.filter((item) => item.group === group);

test("dates move by whole days across months, leap years and clock changes", () => {
  assert.equal(dayGap("2026-06-13", "2027-06-12"), 364);
  assert.equal(moveDate("2026-03-28T23:30", 1), "2026-03-29T23:30");
  assert.equal(moveDate("2027-02-28", 366), "2028-02-29");
  assert.equal(moveDate("2026-06-13", null), "");
  assert.equal(showDate("2027-06-12T01:00"), "Jun 12, 2027, 01:00");
});

test("every stored date moves by the same gap as the event", () => {
  const { metadata: next } = plan({ date: "2027-06-12" });
  assert.equal(next.location.ends, "2027-06-13T01:00");
  assert.equal(next.location.doorsOpen, "18:30");
  assert.equal(next.rsvp.deadline, "2027-05-31");
  assert.equal(next.tickets[0].releases[0].startAt, "2027-02-28T09:00");
  assert.equal(next.map.photo.fetchedAt, "2026-02-02T10:00:00Z");
  assert.equal(metadata.rsvp.deadline, "2026-06-01");
});

test("each moved date is listed with the old one beside it", () => {
  const dates = inGroup(plan({ date: "2027-06-12" }).check, "Dates");
  assert.deepEqual(dates.map((d) => [d.label, d.value, d.note, d.section]), [
    ["Location (ends)", "Jun 13, 2027, 01:00", "Was Jun 14, 2026, 01:00", "location"],
    ["RSVP (deadline)", "May 31, 2027", "Was Jun 1, 2026", "rsvp"],
    ["Tickets: Standard (starts)", "Feb 28, 2027, 09:00", "Was Mar 1, 2026, 09:00", "tickets"],
    ["Tickets: Standard (ends)", "Mar 31, 2027, 09:00", "Was Apr 1, 2026, 09:00", "tickets"],
  ]);
});

test("without a new date the old ones are cleared and the event date is asked for", () => {
  const { metadata: next, check } = plan({ date: "" });
  assert.equal(next.rsvp.deadline, "");
  assert.equal(check.items[0].id, "date");
  assert.equal(check.items[0].mark, "needed");
  assert.equal(inGroup(check, "Dates")[1].value, "No date");
});

test("paid prices are listed in the event's currency, free ones and sponsor deals are not", () => {
  const prices = inGroup(plan({ date: "2027-06-12" }).check, "Prices");
  assert.deepEqual(prices.map((p) => [p.label, p.value]), [["Tickets: Standard", "£25"], ["Sponsors: Gold", "£500"]]);
  assert.equal(priceText(12.5, "eur"), "€12.50");
});

test("links are listed once and pictures are ignored", () => {
  assert.deepEqual(inGroup(plan({ date: "2027-06-12" }).check, "Links").map((l) => l.value), ["https://oldmill.example/parking"]);
});

test("text that still mentions the old year or day is listed", () => {
  const found = inGroup(plan({ date: "2027-06-12" }).check, "Old dates in your text");
  assert.deepEqual(found.map((f) => f.label), ["Summary", "FAQ: When is it?"]);
  assert.match(found[1].value, /13th June/);
  const sameYear = inGroup(plan({ date: "2026-09-12" }).check, "Old dates in your text");
  assert.deepEqual(sameYear.map((f) => f.label), ["FAQ: When is it?"]);
});

test("the list opens with dates, then prices, links, text and what was kept", () => {
  const groups = [...new Set(plan({ date: "" }).check.items.map((item) => item.group))];
  assert.deepEqual(groups, ["Needs your answer", "Dates", "Prices", "Links", "Old dates in your text", "Kept from last time"]);
});

test("people, codes and sponsors kept from last time are listed", () => {
  assert.deepEqual(inGroup(plan({ date: "2027-06-12" }).check, "Kept from last time").map((k) => [k.label, k.value]), [
    ["Guests", "1 person"], ["Access codes", "2 codes"], ["Sponsors: Gold", "1 sponsor"],
  ]);
});

test("every listed path points at the copied value, and editing it closes the item", () => {
  const { metadata: next, check } = plan({ date: "2027-06-12" });
  const copy = { ...event, date: "2027-06-12", ...next };
  for (const item of check.items) assert.deepEqual(readPath(copy, item.path), item.was, item.label);
  assert.equal(syncCheck(check, copy), check);
  const edited = { ...copy, tickets: copy.tickets.map((t) => (t.id === "t1" ? { ...t, price: 30 } : t)) };
  assert.equal(openItems(syncCheck(check, edited)).length, openItems(check).length - 1);
});

test("the name rolls forward with the year", () => {
  assert.equal(nextName("Summer Gala 2026", "2026-06-13", "2027-06-12"), "Summer Gala 2027");
  assert.equal(nextName("Summer Gala", "2026-06-13", "2027-06-12"), "Summer Gala");
  assert.equal(nextName("Summer Gala 2026", "2026-06-13", ""), "Summer Gala 2026");
});

test("an event with nothing stored still makes a plan", () => {
  const { metadata: next, check } = planReuse({ event: { id: "x", name: "Talk", date: "" }, metadata: null }, { date: "2027-01-05" });
  assert.deepEqual(next, {});
  assert.deepEqual(check.items, []);
});

test("every place points at a real section of the event editor", async () => {
  const source = await readFile(new URL("../../../components/internal/screens/events/event_sections.js", import.meta.url), "utf8");
  const sections = source.slice(source.indexOf("export const SECTIONS"));
  for (const [key, [, section]] of Object.entries(PLACES)) {
    assert.ok(section === "design" || new RegExp(`^  ${section}: `, "m").test(sections), `${key} → ${section}`);
  }
});
