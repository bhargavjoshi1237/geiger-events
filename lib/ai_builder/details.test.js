import test from "node:test";
import assert from "node:assert/strict";

import { detailRow } from "./details.js";
import { publishList } from "./publish_list.js";
import { stepLabel, stepsTitle, timeText } from "./steps.js";

const row = (text, section) => {
  const { label, value } = detailRow(text, section);
  return [label, value];
};

test("a changed line reads as a label and a value", () => {
  assert.deepEqual(row("Layout: Editorial", "design"), ["Layout", "Editorial"]);
  assert.deepEqual(row("Standard: £30, sold in releases", "tickets"), ["Standard", "£30 · In releases"]);
  assert.deepEqual(row("Student: free, unlimited", "tickets"), ["Student", "Free · No limit"]);
  assert.deepEqual(row("VIP: Front Row: $1,044.50, 1200 tickets, description Drinks: two", "tickets"), ["VIP: Front Row", "$1,044.50 · 1,200 · description Drinks: two"]);
  assert.deepEqual(row("19:30 Talk: The Future", "schedule"), ["19:30", "Talk: The Future"]);
  assert.deepEqual(row("Ana Silva, Host, Radio One", "guests"), ["Ana Silva", "Host, Radio One"]);
  assert.deepEqual(row("Removed VIP: Front Row", "tickets"), ["VIP: Front Row", "Removed"]);
  assert.deepEqual(row("Dress code?", "faq"), ["", "Dress code?"]);
});

test("colours get a swatch and long values their own line", () => {
  assert.equal(detailRow("Background: #2a1215", "design").colour, "#2a1215");
  assert.equal(detailRow("Tagline: #2a1215 forever", "design").colour, "");
  assert.equal(detailRow("Summary: One night of Irish traditional music in the opera house", "basics").wide, true);
  assert.equal(detailRow("City: Barre", "basics").wide, false);
});

test("a run of steps is told in one line, with its time", () => {
  const step = (label, state = "done") => ({ label, state });
  assert.equal(stepsTitle([step("Looked over your event")]), "Looked over your event");
  assert.equal(stepsTitle([step("Looked over your event"), step("Picked colours from your cover")]), "2 steps");
  assert.equal(stepsTitle([step("Read a.org"), step("Reading b.org didn't work", "failed")]), "2 steps, 1 problem");
  assert.equal(stepsTitle([step("Read a.org"), step("Checking tickets", "stopped")]), "2 steps, stopped");
  assert.equal(stepsTitle([step("Reading b.org didn't work", "failed")]), "Reading b.org didn't work");
  assert.equal(stepsTitle([step("Checking tickets", "stopped")]), "Checking tickets, stopped");
  assert.deepEqual([400, 9400, 72000, NaN].map(timeText), ["", "9s", "1m 12s", ""]);
});

test("a search in the settings reads as a search", () => {
  assert.equal(stepLabel("find_settings", { search: "page design phone layout" }, true), 'Looked for "page design phone layout" in the settings');
  assert.equal(stepLabel("find_settings", {}, false), "Finding the right setting");
});

test("the publish list says what is there and what is left", () => {
  const left = (event) => publishList(event).filter((item) => !item.done).map((item) => item.label);
  assert.deepEqual(left({}), ["Date and place", "Tickets and prices", "Cover picture", "Summary"]);
  const ready = { date: "2027-03-05", time: "19:00", type: "Online", tickets: [{}], coverUrl: "x", summary: "One night" };
  assert.deepEqual(left(ready), []);
  assert.deepEqual(left({ ...ready, draftCheck: { items: [{ blocking: true, state: "open" }, { blocking: true, state: "done" }] } }), ["1 answer to check"]);
});
