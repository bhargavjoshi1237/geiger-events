import test from "node:test";
import assert from "node:assert/strict";

import { blocksPublishing, closeItems, confirmFacts, groupItems, isConfirmed, leavesDraft, openItems, readPath, syncCheck, writePath } from "./draft_check.js";

const item = (patch) => ({ id: "a", group: "Dates", mark: "carried", state: "open", blocking: true, path: ["rsvp", "deadline"], was: "2027-05-01", ...patch });
const check = (items, patch) => ({ version: 1, source: "reuse", final: "open", items, ...patch });

test("a path walks objects and picks list items by id", () => {
  const event = { tickets: [{ id: "t1", price: 20 }, { id: "t2", price: 80 }], guests: [{}, {}] };
  assert.equal(readPath(event, ["tickets", "#t2", "price"]), 80);
  assert.equal(readPath(event, ["tickets", "#gone", "price"]), undefined);
  assert.equal(readPath(event, ["guests", "length"]), 2);
  assert.equal(readPath(event, ["nothing", "here"]), undefined);
});

test("changing a carried value closes its item, leaving it alone keeps it open", () => {
  const before = check([item()]);
  assert.equal(syncCheck(before, { rsvp: { deadline: "2027-05-01" } }), before);
  const after = syncCheck(before, { rsvp: { deadline: "2027-04-20" } });
  assert.deepEqual([after.items[0].state, after.items[0].changed], ["done", true]);
  assert.equal(syncCheck(before, { rsvp: {} }).items[0].state, "done");
});

test("a flagged text in a list without ids stays open when the list shifts", () => {
  const before = check([item({ path: ["spots", "#s1", "benefits", "2"], was: undefined, find: ["12 June 2026"] })]);
  const spots = (benefits) => ({ spots: [{ id: "s1", benefits }] });
  const dinner = "Dinner on 12 June 2026";
  assert.equal(openItems(syncCheck(before, spots(["Logo", "Booth", dinner]))).length, 1);
  assert.equal(openItems(syncCheck(before, spots(["Booth", dinner]))).length, 1);
  assert.equal(openItems(syncCheck(before, spots(["Booth", "Dinner"]))).length, 0);
  assert.equal(openItems(syncCheck(before, { spots: [] })).length, 0);
});

test("a needed item only closes once it has a real answer", () => {
  const before = check([item({ mark: "needed", path: ["date"], was: "" })]);
  assert.equal(openItems(syncCheck(before, { date: "" })).length, 1);
  assert.equal(openItems(syncCheck(before, { date: "2027-06-12" })).length, 0);
});

test("a needed item with a stand-in value stays open until the stand-in is replaced", () => {
  const before = check([item({ mark: "needed", path: ["name"], was: "Untitled event" })]);
  assert.equal(openItems(syncCheck(before, { name: "Untitled event" })).length, 1);
  assert.equal(openItems(syncCheck(before, { name: "" })).length, 1);
  assert.equal(openItems(syncCheck(before, { name: "Summer Gala" })).length, 0);
});

const gala = { date: "2027-06-12", time: "19:00", venue: "Old Mill", tickets: [{ id: "t1", price: 25 }, { id: "t2", price: 0 }] };

test("publishing waits for every open item and the final look", () => {
  const open = check([item()]);
  assert.equal(blocksPublishing(open, gala), true);
  assert.equal(blocksPublishing(confirmFacts(open, gala), gala), true);
  const closed = closeItems(open, ["a"]);
  assert.equal(blocksPublishing(closed, gala), true);
  assert.equal(blocksPublishing(confirmFacts(closed, gala), gala), false);
  assert.equal(blocksPublishing(undefined, gala), false);
  assert.equal(blocksPublishing(confirmFacts(check([item({ blocking: false })]), gala), gala), false);
});

test("the final look has to be repeated when the date, time, zone, venue, currency or a price changes", () => {
  const done = confirmFacts(check([]), gala);
  // The database hands objects back with their keys in another order.
  const stored = { ...done, confirmed: Object.fromEntries(Object.entries(done.confirmed).reverse()) };
  assert.equal(isConfirmed(stored, gala), true);
  assert.equal(isConfirmed(stored, { ...gala, summary: "New words" }), true);
  for (const change of [{ date: "2027-06-13" }, { time: "" }, { timezone: "Europe/Berlin" }, { venue: "Town Hall" }, { payments: { currency: "gbp" } }, { tickets: [{ id: "t1", price: 30 }, { id: "t2", price: 0 }] }, { tickets: [] }]) {
    assert.equal(blocksPublishing(stored, { ...gala, ...change }), true, JSON.stringify(change));
  }
  assert.equal(isConfirmed({ ...done, confirmed: undefined }, gala), false);
});

test("every move out of Draft is held back", () => {
  assert.equal(leavesDraft("Draft", "On Sale"), true);
  assert.equal(leavesDraft("Draft", "Ended"), true);
  assert.equal(leavesDraft("Draft", "Draft"), false);
  assert.equal(leavesDraft("On Sale", "Sold out"), false);
});

test("a flagged piece of text closes its item only once that piece is gone", () => {
  const before = check([item({ path: ["description"], was: undefined, find: ["2026", "13 June"] })]);
  assert.equal(syncCheck(before, { description: "Back on 13 June 2026, with cake" }), before);
  assert.equal(openItems(syncCheck(before, { description: "Back on 12 June 2026" })).length, 1);
  const after = syncCheck(before, { description: "Back on 12 June 2027" });
  assert.deepEqual([after.items[0].state, after.items[0].changed], ["done", true]);
  assert.equal(openItems(syncCheck(before, {})).length, 0);
});

test("a cleared date can't be waved through, and closes when it is filled in or its ticket goes", () => {
  const before = check([item({ mark: "needed", path: ["tickets", "#t1", "startAt"], was: "", old: "2026-03-01" })]);
  assert.equal(openItems(closeItems(before, ["a"])).length, 1);
  assert.equal(openItems(syncCheck(before, { tickets: [{ id: "t1", startAt: "" }] })).length, 1);
  assert.equal(openItems(syncCheck(before, { tickets: [{ id: "t1", startAt: "2027-03-01" }] })).length, 0);
  assert.equal(openItems(syncCheck(before, { tickets: [] })).length, 0);
  assert.equal(openItems(closeItems(check([item({ mark: "needed", optional: true })]), ["a"])).length, 0);
});

test("writing at a path leaves everything else as it was", () => {
  const tickets = [{ id: "t1", releases: [{ id: "r1", startAt: "" }, { id: "r2", startAt: "" }] }, { id: "t2" }];
  const next = writePath({ tickets, name: "Gala" }, ["tickets", "#t1", "releases", "1", "startAt"], "2027-01-01");
  assert.deepEqual(next, { name: "Gala", tickets: [{ id: "t1", releases: [{ id: "r1", startAt: "" }, { id: "r2", startAt: "2027-01-01" }] }, { id: "t2" }] });
  assert.equal(tickets[0].releases[1].startAt, "");
  assert.deepEqual(writePath({}, ["rsvp", "deadline"], "x"), { rsvp: { deadline: "x" } });
});

test("items group under their heading in order", () => {
  const groups = groupItems([item(), item({ id: "b", group: "Prices" }), item({ id: "c" })]);
  assert.deepEqual(groups.map((g) => [g.group, g.items.map((i) => i.id)]), [["Dates", ["a", "c"]], ["Prices", ["b"]]]);
});
