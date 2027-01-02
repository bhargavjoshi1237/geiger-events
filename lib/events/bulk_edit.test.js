import test from "node:test";
import assert from "node:assert/strict";

import { changeProblem, planBulkEdit, ticketNames, undoEdit } from "./bulk_edit.js";

const now = new Date("2026-12-25T12:00:00Z");
const event = (over = {}) => ({
  id: "e1", name: "Winter Gala", status: "On Sale", visibility: "Public", isListable: false, date: "2027-01-10", time: "19:30", timezone: "Europe/London", sold: 0,
  tickets: [{ id: "a", name: "Adult", price: 60 }, { id: "c", name: "Child", price: 25, rules: { minPerOrder: 1 } }, { id: "f", name: "Carer", price: 0 }],
  ...over,
});
const one = (over, change, options) => planBulkEdit([event(over)], change, { now, ...options })[0];
const up = (amount, more = {}) => ({ kind: "prices", how: "up", unit: "percent", amount, ...more });
const prices = (row) => row.edit.settings.tickets.map((t) => t.price);

test("prices go up by a percentage, and free tickets stay free", () => {
  const row = one({}, up(10));
  assert.deepEqual(prices(row), [66, 27.5, 0]);
  assert.deepEqual(row.lines, [{ label: "Adult", from: "$60", to: "$66" }, { label: "Child", from: "$25", to: "$27.50" }]);
  assert.deepEqual(row.edit.settings.tickets[1].rules, { minPerOrder: 1 });
});

test("only the ticket chosen by name changes, whatever its capitals, even a free one", () => {
  assert.deepEqual(prices(one({}, up(10, { ticket: "adult " }))), [66, 25, 0]);
  assert.deepEqual(prices(one({}, { kind: "prices", how: "set", unit: "percent", amount: "5", ticket: "Carer" })), [60, 25, 5]);
  assert.equal(one({}, up(10, { ticket: "VIP" })).skip, "No ticket called VIP");
});

test("cents are exact, whole amounts are on request, and yen has no cents", () => {
  assert.equal(prices(one({ tickets: [{ name: "A", price: 1.005 }] }, { kind: "prices", how: "up", unit: "amount", amount: 0.1 }))[0], 1.11);
  assert.deepEqual(prices(one({}, up(10, { round: true }))), [66, 28, 0]);
  assert.equal(prices(one({ payments: { currency: "jpy" }, tickets: [{ name: "A", price: 1005 }] }, up(10)))[0], 1106);
});

test("lowering never makes a paid ticket free, but setting a price to zero may", () => {
  assert.equal(one({}, { kind: "prices", how: "down", unit: "amount", amount: 25 }).skip, "Child costs only $25, so it would become free");
  assert.deepEqual(prices(one({}, { kind: "prices", how: "set", amount: 0 })), [0, 0, 0]);
  assert.equal(changeProblem({ kind: "prices", how: "down", unit: "percent", amount: 100 }), "Lower prices by less than 100%.");
});

test("events with nothing to change say why", () => {
  assert.equal(one({ tickets: [] }, up(10)).skip, "No paid tickets");
  assert.equal(one({}, { kind: "prices", how: "set", amount: 60, ticket: "Adult" }).skip, "Already set this way");
  assert.equal(one({ date: "" }, { kind: "dates", days: 7, time: "" }).skip, "No date set yet");
  assert.equal(one({}, { kind: "field", field: "status", value: "On Sale" }).skip, "Already set this way");
});

test("moving a live event moves what is still to come and leaves what has passed", () => {
  const row = one({
    earlybird: { startAt: "2026-12-01T09:00", endAt: "2026-12-20T23:00" },
    tickets: [{ id: "a", name: "Adult", price: 60, rules: { sales: { mode: "window", startAt: "2026-12-10T10:00", endAt: "2027-01-10T18:00" } } }],
    occurrence: { sourceId: "s", date: "2027-01-10" },
  }, { kind: "dates", days: 7, time: "" });
  assert.deepEqual(row.edit.columns, { event_date: "2027-01-17" });
  assert.deepEqual(row.edit.seenColumns, { event_date: "2027-01-10" });
  assert.deepEqual(Object.keys(row.edit.settings), ["tickets"]);
  assert.deepEqual(row.edit.settings.tickets[0].rules.sales, { mode: "window", startAt: "2026-12-10T10:00", endAt: "2027-01-17T18:00" });
  assert.equal(row.movesOthers, true);
});

test("a draft, or an event that is over, moves whole", () => {
  const earlybird = { startAt: "2026-11-01T09:00", endAt: "2026-12-20T23:00" };
  for (const over of [{ status: "Draft" }, { date: "2026-12-01" }]) {
    assert.deepEqual(one({ ...over, earlybird }, { kind: "dates", days: 30, time: "" }).edit.settings.earlybird, { startAt: "2026-12-01T09:00", endAt: "2027-01-19T23:00" });
  }
});

test("a new start time leaves the date alone, and a past date is pointed out", () => {
  const row = one({}, { kind: "dates", days: 0, time: "20:00" });
  assert.deepEqual([row.edit.columns, row.edit.settings], [{ event_time: "20:00" }, {}]);
  assert.equal(one({}, { kind: "dates", days: -30, time: "" }).past, true);
});

test("the preview knows which events will email their ticket holders", () => {
  const move = { kind: "dates", days: 7, time: "" };
  assert.equal(one({ sold: 3 }, move).notifies, true);
  assert.equal(one({ sold: 0 }, move).notifies, false);
  assert.equal(one({ sold: 3, status: "Draft" }, move).notifies, false);
  assert.equal(one({ sold: 3 }, up(10)).notifies, false);
});

test("editing and publishing are separate permissions", () => {
  const access = () => ({ canEdit: true, canPublish: false });
  assert.equal(one({}, up(10), { access }).skip, "");
  assert.equal(one({}, { kind: "field", field: "visibility", value: "Private" }, { access }).skip, "Your role can't change this");
});

test("undo writes the old values and expects the new ones", () => {
  const { edit } = one({}, { kind: "field", field: "isListable", value: true });
  assert.deepEqual(undoEdit(edit), { id: "e1", columns: { is_listable: false }, settings: {}, seenColumns: { is_listable: true }, seenSettings: {} });
});

test("ticket names are listed once", () => {
  assert.deepEqual(ticketNames([event(), event({ tickets: [{ name: "adult" }, { name: "VIP" }] })]), ["adult", "Carer", "Child", "VIP"]);
});
