import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const mocks = {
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
const { projectedDemand } = await import("./demand.js");
const { orderLines } = await import("../orders/lines.js");

const event = { tickets: [{ id: "a", name: "Adult" }, { id: "c", name: "Child" }] };
const order = (row, cancelledAt = null) => ({ cancelledAt, ticket: row.ticket_name, quantity: row.quantity, lines: orderLines(row) });
const orders = [
  order({ ticket_name: "Adult", quantity: 4 }),
  order({ ticket_name: "2 × Adult, 1 × Child", quantity: 3, metadata: { lines: [{ ticketId: "a", name: "Adult", qty: 2, price: 30, unit: 30 }, { ticketId: "c", name: "Child", qty: 1, price: 15, unit: 15 }] } }),
  order({ ticket_name: "Child", quantity: 5 }, "2026-11-09T00:00:00Z"),
];
const demand = (ticketIds) => projectedDemand({ issuance: "ticket", ticketIds, qtyPerAttendee: 2 }, event, orders);

test("items per ticket count only the matching lines of a mixed order", () => {
  assert.equal(demand(["c"]), 2);
  assert.equal(demand(["a"]), 12);
});

test("the event's own tally still wins over counting orders", () => {
  assert.equal(projectedDemand({ issuance: "ticket", ticketIds: ["a"], qtyPerAttendee: 1 }, { ...event, ticketSold: { a: 9 } }, orders), 9);
});
