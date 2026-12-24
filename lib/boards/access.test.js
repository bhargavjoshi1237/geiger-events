import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const mocks = {
  "@/lib/supabase/contacts": "export const listGuests=()=>[];",
  "@/lib/supabase/orders": "export const listOrders=()=>[];",
  "@/lib/supabase/segments": "export const listSegments=()=>[];export const isSegmentMember=()=>false;",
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
const { boardVisibleTo } = await import("./access.js");

const row = (extra) => ({ buyer_email: "Ada@x.io", buyer_name: "Ada", status: "confirmed", cancelled_at: null, ticket_name: "GA", quantity: 1, metadata: {}, ...extra });
const mixed = row({ ticket_name: "2 × Adult, 1 × Child", quantity: 3, metadata: { lines: [{ ticketId: "a", name: "Adult", qty: 2, price: 30, unit: 30 }, { ticketId: "c", name: "Child", qty: 1, price: 15, unit: 15 }] } });
const board = (tickets) => ({ project_id: "p1", event_id: "e1", audience: { mode: "filtered", filters: { tickets } } });
const sees = (tickets, order) => boardVisibleTo(board(tickets), { email: "ada@x.io", ordersByEvent: new Map([["e1", [order]]]) });

test("a board for one ticket type reaches an order that holds it among others", () => {
  assert.equal(sees(["Child"], mixed), true);
  assert.equal(sees(["Adult"], mixed), true);
  assert.equal(sees(["VIP"], mixed), false);
});

test("an ordinary order still matches by its own ticket", () => {
  assert.equal(sees(["GA"], row()), true);
  assert.equal(sees(["Child"], row()), false);
});
