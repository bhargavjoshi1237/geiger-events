import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const mocks = {
  "@/lib/supabase/admin": "export const adminClient=()=>globalThis.__portalReads.db;",
  "@/lib/supabase/order_seats":
    "export const seatsForOrders=async(ids)=>{globalThis.__portalReads.asked.push(ids);return globalThis.__portalReads.seats;};",
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { getMemberOrder, getOrderPublic, listMemberOrders, ticketsFromOrders } = await import("./reads.js");
const { buildEventICS } = await import("./calendar.js");

const rows = [{ id: "o1", quantity: 2, status: "confirmed" }, { id: "o2", quantity: 1, status: "confirmed" }];
const seats = [{ section: "A", row: "F", seat: "12" }, { section: "A", row: "F", seat: "13" }];
const LABEL = "Sec A · Row F · Seats 12, 13";

function use(byOrder) {
  const query = {
    select: () => query,
    eq: () => query,
    ilike: () => query,
    order: async () => ({ data: rows, error: null }),
    maybeSingle: async () => ({ data: rows[0], error: null }),
  };
  globalThis.__portalReads = { asked: [], seats: byOrder, db: { from: () => query } };
}

test("orders and tickets carry their seats from one read for the whole list", async () => {
  use(new Map([["o1", { seats }]]));
  const orders = await listMemberOrders("ada@x.io");
  assert.deepEqual(globalThis.__portalReads.asked, [["o1", "o2"]]);
  assert.deepEqual(orders.map((o) => [o.seats, o.seatLabel]), [[seats, LABEL], [[], ""]]);
  assert.deepEqual(ticketsFromOrders(orders).map((t) => [t.seats, t.seatLabel]), [[seats, LABEL], [[], ""]]);
});

test("a ticket says when its code refreshes, or the account shows a picture without a code", async () => {
  use(new Map());
  rows[0].event = { liveCodes: true };
  const tickets = ticketsFromOrders(await listMemberOrders("ada@x.io"));
  delete rows[0].event;
  assert.deepEqual(tickets.map((t) => t.liveCode), [true, false]);
});

test("a single order carries its seats, for the member and by order id", async () => {
  use(new Map([["o1", { seats }]]));
  assert.equal((await getMemberOrder("ada@x.io", "o1")).seatLabel, LABEL);
  assert.equal((await getOrderPublic("o1")).seatLabel, LABEL);
});

test("a failed seat read still lists the orders", async () => {
  use(null);
  assert.deepEqual((await listMemberOrders("ada@x.io")).map((o) => o.seatLabel), ["", ""]);
});

test("tickets list each type of a mixed order, and the calendar entry doesn't count them twice", () => {
  const lines = [{ ticketId: "a", name: "Adult", qty: 2, price: 30, unit: 30 }, { ticketId: "c", name: "Child", qty: 1, price: 15, unit: 15 }];
  const base = { id: "o1", eventId: "e1", eventName: "Finals", eventDate: "2026-11-28", eventTime: "19:00", status: "confirmed", orderCode: "ABC" };
  const mixed = { ...base, ticket: "2 × Adult, 1 × Child", quantity: 3, lines };
  assert.deepEqual(ticketsFromOrders([mixed])[0].lines, lines);
  const text = (order) => buildEventICS(order).replace(/\r\n[ \t]/g, "").replaceAll("\\,", ",");
  assert.ok(text(mixed).includes("Your tickets: 2 × Adult, 1 × Child · ABC"));
  assert.ok(text({ ...base, ticket: "GA", quantity: 2, lines: lines.slice(0, 1) }).includes("Your ticket: GA × 2 · ABC"));
});
