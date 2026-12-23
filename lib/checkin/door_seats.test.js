import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

import { fakeDb } from "../control/testing/fake_db.js";

const root = new URL("../../", import.meta.url);
const mocks = {
  "@/lib/supabase/order_seats": "export const seatsForOrders=async(ids)=>globalThis.__doorSeats(ids);",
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
const { seatsForGuests } = await import("./door_seats.js");

const NONE = { seats: [], seatLabel: "" };
const f12 = { section: "A", row: "F", seat: "12" };

test("each guest gets their own seats, by order or by the email they registered with", async () => {
  globalThis.__doorSeats = (ids) => {
    assert.deepEqual(ids.filter(Boolean), ["o1", "o2"]);
    return new Map([["o1", { seats: [f12] }]]);
  };
  const db = fakeDb({
    tables: {
      registrations: [
        { id: "r1", event_id: "e1", email: "ada@x.io" },
        { id: "r2", event_id: "other", email: "ada@x.io" },
      ],
      seat_assignments: [
        { event_id: "e1", attendee_email: "ada@x.io", released_at: null, seat: { row_label: "B", seat_label: "4", section: { name: "C" } } },
      ],
    },
  });
  const guests = [{ orderId: "o1" }, { orderId: "o2" }, { registrationId: "r1" }, { registrationId: "r2" }, {}];
  const seating = await seatsForGuests(db, "e1", guests);
  assert.deepEqual(seating.map((s) => s.seatLabel), ["Sec A · Row F · Seat 12", "", "Sec C · Row B · Seat 4", "", ""]);
});

test("a failed read leaves the seats out and never throws", async (t) => {
  t.mock.method(console, "error", () => {});
  globalThis.__doorSeats = () => null;
  const db = fakeDb({ errors: { registrations: { message: "offline" } } });
  assert.deepEqual(await seatsForGuests(db, "e1", [{ orderId: "o1" }, { registrationId: "r1" }]), [NONE, NONE]);
});
