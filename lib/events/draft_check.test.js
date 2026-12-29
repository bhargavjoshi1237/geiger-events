import test from "node:test";
import assert from "node:assert/strict";

import { blocksPublishing, closeItems, groupItems, leavesDraft, openItems, readPath, syncCheck } from "./draft_check.js";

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

test("publishing waits for every open item and the final look", () => {
  const open = check([item()]);
  assert.equal(blocksPublishing(open), true);
  const closed = closeItems(open, ["a"]);
  assert.equal(blocksPublishing(closed), true);
  assert.equal(blocksPublishing({ ...closed, final: "done" }), false);
  assert.equal(blocksPublishing(undefined), false);
  assert.equal(blocksPublishing(check([item({ blocking: false })], { final: "done" })), false);
});

test("only a move out of Draft towards the public is held back", () => {
  assert.equal(leavesDraft("Draft", "On Sale"), true);
  assert.equal(leavesDraft("Draft", "Scheduled"), true);
  assert.equal(leavesDraft("Draft", "Ended"), false);
  assert.equal(leavesDraft("On Sale", "Sold out"), false);
});

test("items group under their heading in order", () => {
  const groups = groupItems([item(), item({ id: "b", group: "Prices" }), item({ id: "c" })]);
  assert.deepEqual(groups.map((g) => [g.group, g.items.map((i) => i.id)]), [["Dates", ["a", "c"]], ["Prices", ["b"]]]);
});
