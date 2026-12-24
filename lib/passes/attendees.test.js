import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const mocks = {
  "@/lib/supabase/registrations": "export const listRegistrationsByEvent=async()=>[];",
  "@/lib/supabase/orders": "export const listOrders=async()=>globalThis.__passes.orders;",
  "@/lib/supabase/seating": "export const listAssignments=async()=>globalThis.__passes.seats;",
  "@/lib/supabase/event_team": "export const listEventTeam=async()=>[];",
  "@/lib/supabase/conference": "export const conferenceApi={list:async()=>[]};",
  "@/lib/supabase/expo": "export const listBoothAssignments=async()=>[];",
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(/^\.\.?\/[^.]+$/.test(specifier) ? `${specifier}.js` : specifier, context);
  },
});
const { listPassAttendees } = await import("./attendees.js");

const lines = [{ ticketId: "a", name: "Adult", qty: 2, price: 30, unit: 30 }, { ticketId: "c", name: "Child", qty: 1, price: 15, unit: 15 }];
const tiers = async (order, seats) => {
  globalThis.__passes = { orders: [{ id: "o1", name: "Ada", email: "ada@x.io", ...order }], seats };
  return (await listPassAttendees("e1", "p1")).map((pass) => [pass.seatLabel, pass.tier]);
};
const mixed = { ticket: "2 × Adult, 1 × Child", quantity: 3, lines };
const seat = (seatId, ticketId) => ({ orderId: "o1", seatId, ticketId, label: seatId });

test("each pass of a mixed order shows its own seat's ticket", async () => {
  assert.deepEqual(await tiers(mixed, [seat("A3", "a"), seat("A1", "c"), seat("A2", "a")]), [["A1", "Child"], ["A2", "Adult"], ["A3", "Adult"]]);
});

test("without its seats, a mixed order's passes take the lines in turn", async () => {
  assert.deepEqual(await tiers(mixed, null), [["", "Adult"], ["", "Adult"], ["", "Child"]]);
});

test("an ordinary order's passes keep its ticket", async () => {
  assert.deepEqual(await tiers({ ticket: "GA", quantity: 2, lines: [{ ...lines[0], name: "GA" }] }, [seat("B1", "a")]), [["B1", "GA"], ["", "GA"]]);
});
