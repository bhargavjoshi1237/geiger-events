import test from "node:test";
import assert from "node:assert/strict";

import { differences } from "./differences.js";
import { eventWith } from "./preview.js";
import { liveVersion, scheduleProblem, scheduleWords, whatHappened, when } from "./words.js";

const state = (columns, metadata = {}) => ({ columns, metadata });
const told = (before, after) => Object.fromEntries(differences(before, after).map(({ label, lines }) => [label, lines]));
const ZONE = "America/New_York";

test("fields are told with what they were and what they become", () => {
  assert.deepEqual(
    told(
      state({ name: "Gala", event_date: "2027-05-01", event_time: "19:00", venue: "", capacity: 0, summary: "Short", gallery: ["a"], cover_url: "https://x.test/a.png", city: null }),
      state({ name: "Gala 2027", event_date: "2027-05-08", event_time: "20:00", venue: "Old Mill", capacity: 1500, summary: "", gallery: ["a", "b"], cover_url: "https://x.test/b.png", city: "" }),
    ),
    {
      "Event name": ["“Gala” to “Gala 2027”"],
      Date: ["May 1, 2027 to May 8, 2027"],
      Time: ["19:00 to 20:00"],
      Venue: ["Set to “Old Mill”"],
      Capacity: ["no limit to 1,500"],
      Summary: ["Removed"],
      Gallery: ["1 to 2 pictures"],
      "Cover image": ["Changed"],
    },
  );
});

test("tickets are told by name, price and how many", () => {
  const before = state({}, { payments: { currency: "gbp" }, tickets: [{ id: "a", name: "Standard", price: 25, qty: 100 }, { id: "b", name: "VIP", price: 80, qty: 10 }, { id: "c", name: "Guest", price: 0, qty: 0 }, { id: "d", name: "Same", price: 5, qty: 1, description: "" }] });
  const after = state({}, { payments: { currency: "gbp" }, tickets: [{ id: "c", name: "Friends", price: 0, qty: 0, description: "Bring one" }, { id: "a", name: "Standard", price: 20, qty: 1500 }, { id: "e", name: "Late", price: 12.5, qty: 5 }, { id: "d", name: "Same", price: "5", qty: 1 }] });
  assert.deepEqual(told(before, after), {
    Tickets: [
      "Added Late: £12.50, 5 for sale",
      "Friends: was called Guest, other settings changed",
      "Standard: £25 to £20, 100 for sale to 1,500 for sale",
      "Removed VIP: £80, 10 for sale",
      "New order",
    ],
  });
});

test("lists, switches, features and the design read plainly", () => {
  const before = state({}, {
    faq: [{ id: "1", q: "Parking?" }, { id: "2", q: "Food?" }],
    ticketRules: { earlybird: true },
    express: { enabled: false },
    disclaimer: { enabled: true, text: "Old", items: [1] },
    pageDesign: { mode: "standard", theme: { layout: "a", radius: "sharp", fontBody: "sans" } },
    tags: ["one"],
    sectionTitles: { guests: "Guests" },
  });
  const after = state({}, {
    faq: [{ id: "1", q: "Parking?", a: "Yes" }, { id: "3", q: "" }],
    ticketRules: { earlybird: false, donation: true, bundles: false },
    express: { enabled: true },
    disclaimer: { enabled: true, text: "New", items: [2], note: "" },
    pageDesign: { mode: "custom", theme: { layout: "b", radius: "sharp", fontBody: "poppins" }, extra: 1 },
    tags: [],
    someNewSetting: true,
  });
  assert.deepEqual(told(before, after), {
    FAQ: ["Added: one without a name", "Changed: Parking?", "Removed: Food?"],
    "Ticket rules": ["Early-bird pricing: off", "Donations: on"],
    "Express Lane": ["Turned on"],
    Disclaimer: ["Text: “Old” to “New”", "Items changed"],
    "Page design": ["Style changed", "Layout changed", "Fonts changed", "Other settings changed"],
    "Section headings": ["Guests: removed"],
    "Some new setting": ["On"],
    Tags: ["Removed"],
  });
});

test("nothing is told when nothing changed for the person", () => {
  assert.deepEqual(differences(state({ name: "A", venue: null }, { a: { x: 1, y: 2 }, tickets: [] }), state({ name: "A", venue: "" }, { a: { y: 2, x: 1 }, faq: [] })), []);
  assert.deepEqual(differences(undefined, null), []);
});

test("every change is told, whatever shape it has", () => {
  const values = [undefined, null, "", "x", 0, 5, true, false, [], ["a"], [{ id: 1, name: "n" }], [{ name: "n" }], {}, { a: 1 }, { a: { b: 1 } }, { enabled: true }];
  for (const key of ["anything", "tickets", "pageDesign", "ticketRules"]) {
    for (const before of values) {
      for (const after of values) {
        for (const { label, lines } of differences(state({}, { [key]: before }), state({}, { [key]: after }))) {
          assert.ok(label && lines.length && lines.every((line) => line && !/undefined|null|NaN|object/.test(line)), JSON.stringify([key, before, after, lines]));
        }
      }
    }
  }
});

test("a page preview has the version's content and nothing left over from the live event", () => {
  const event = { id: "e", status: "On Sale", name: "Now", venueId: "v", faq: [1], ticketSold: { a: 1 }, seating: {} };
  const shown = eventWith(event, state({}, { faq: [1] }), state({ name: "Then", venue_id: null, event_date: null, capacity: 0 }, { tickets: [2] }));
  assert.equal(shown.name, "Then");
  assert.equal(shown.venueId, null);
  assert.equal(shown.date, "");
  assert.equal(shown.capacity, 0);
  assert.equal(shown.faq, undefined);
  assert.deepEqual([shown.tickets, shown.ticketSold, shown.seating, shown.status], [[2], { a: 1 }, {}, "On Sale"]);
});

test("times are on the event's own clock", () => {
  assert.equal(when("2027-07-01T14:00:00Z", ZONE), "Jul 1, 2027, 10:00 AM EDT");
  assert.equal(when("2027-07-01T14:00:00Z", ZONE, { zone: false }), "Jul 1, 2027, 10:00 AM");
  assert.equal(when("", ZONE), "");
  assert.equal(when("nonsense", ZONE), "");
});

test("the live version is the newest that was live, else one put aside", () => {
  const versions = [{ id: "4", source: "prepared", mark: "x" }, { id: "3", source: "edit", mark: "x" }, { id: "1", source: "edit", mark: "x" }];
  assert.equal(liveVersion({ mark: "x", versions }), "3");
  assert.equal(liveVersion({ mark: "x", versions: versions.slice(0, 1) }), "4");
  assert.equal(liveVersion({ mark: "y", versions }), null);
});

test("what happened and what a schedule does are said plainly", () => {
  assert.equal(whatHappened({ source: "ai" }), "Changed with AI");
  assert.deepEqual([whatHappened({ source: "edit", createdBy: "u" }), whatHappened({ source: "edit", createdBy: null })], ["Edited", "Kept automatically"]);
  assert.equal(whatHappened({ source: "restored", fromNumber: 4 }), "Version 4 made live");
  assert.equal(whatHappened({ source: "scheduled", fromNumber: null }), "Went back after a scheduled version");
  const [startsAt, endsAt] = ["2027-07-01T14:00:00Z", "2027-07-02T14:00:00Z"];
  assert.deepEqual(scheduleWords({ state: "waiting", startsAt, endsAt: null }, ZONE), ["Goes live Jul 1, 2027, 10:00 AM EDT", "Stays live after that"]);
  assert.deepEqual(scheduleWords({ state: "refused", startsAt, endsAt, startedAt: startsAt, reason: "No tickets left." }, ZONE), ["Couldn't go back Jul 2, 2027, 10:00 AM EDT", "No tickets left."]);
  assert.deepEqual(scheduleWords({ state: "done", startsAt, endsAt, startedAt: startsAt, endedAt: endsAt, notes: { replaced: ["name"], kept: ["tickets", "event_date"], soldOut: ["Flash"] } }, ZONE), [
    "Went back Jul 2, 2027, 10:00 AM EDT",
    "Changed by hand before it went live, and replaced by this version: Event name.",
    "Changed by hand in the meantime and left as it is: Tickets and Date.",
    "People already hold Flash, so it stays on the event as sold out.",
  ]);
});

test("a schedule form says what is missing", () => {
  // 10:00 in New York.
  const now = new Date("2027-07-01T14:00:00Z");
  const field = (form) => scheduleProblem({ startDate: "2027-07-01", startTime: "10:30", ...form }, ZONE, now)?.field ?? null;
  assert.equal(field({}), null);
  assert.equal(field({ startDate: "" }), "Go live on");
  assert.equal(field({ startTime: "" }), "Go live at");
  assert.equal(field({ startTime: "10:00" }), "Go live on");
  assert.equal(field({ startDate: "2027-06-30" }), "Go live on");
  assert.equal(field({ back: true, endDate: "", endTime: "11:00" }), "Go back on");
  assert.equal(field({ back: true, endDate: "2027-07-01", endTime: "" }), "Go back at");
  assert.equal(field({ back: true, endDate: "2027-07-01", endTime: "10:30" }), "Go back on");
  assert.equal(field({ back: true, endDate: "2027-07-02", endTime: "09:00" }), null);
});
