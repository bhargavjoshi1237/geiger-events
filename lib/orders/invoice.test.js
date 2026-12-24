import test from "node:test";
import assert from "node:assert/strict";

import { buildQuote, orderRecord } from "../events/quote.js";
import { taxFor } from "../events/tax.js";
import { invoiceDocument, invoiceNumber, invoicePage } from "./invoice.js";

const tax = (inclusive) => ({ tax: taxFor({ enabled: true, inclusive, rates: [{ id: "v", name: "VAT", percent: 20, tickets: true, addons: true }] }) });
const rowFor = (event, input, extra = {}) => {
  const quote = buildQuote(event, { currency: "usd", ...input });
  return { id: "o", quantity: input.qty, ticket_name: "Adult", ticket_price: input.ticketSubtotal / input.qty, total: quote.total / 100, metadata: orderRecord(quote, { event, qty: input.qty, unit: input.ticketSubtotal / input.qty, discount: { code: "TEN" }, ...extra }) };
};
const adds = (doc) => Math.round((doc.lines.reduce((n, l) => n + l.amount, 0) + (doc.tax && !doc.tax.inclusive ? doc.tax.lines.reduce((n, t) => n + t.amount, 0) : 0)) * 100);

test("every line, discount and tax adds up to the total", () => {
  for (const inclusive of [false, true]) {
    const event = { name: "Gala", ...tax(inclusive), donation: { cause: "The roof" } };
    const order = rowFor(event, { ticketSubtotal: 59.97, addonUnit: 4, qty: 3, codeAmount: 6, donation: 5 });
    const doc = invoiceDocument(order, event);
    assert.equal(adds(doc), Math.round(order.total * 100));
    assert.deepEqual(doc.lines.map((l) => l.label), ["Adult", "Add-ons", "Discount (TEN)", "Donation: The roof"]);
  }
});

test("an order without a breakdown is one line", () => {
  const doc = invoiceDocument({ total: 45, quantity: 2, ticket_name: "Adult", ticket_price: 25, metadata: { discount: { code: "X" } } }, { name: "Gala" });
  assert.deepEqual(doc.lines, [{ label: "2 × Adult", amount: 45 }]);
  assert.equal(doc.tax, null);
});

test("names from buyers and organisers can't add markup", () => {
  const doc = invoiceDocument({ total: 1, buyer_name: "<script>x</script>", metadata: {} }, { name: "A&B", invoiceProfile: { businessName: "<b>Us</b>", receiptFooter: "Hi\n<i>" } });
  const html = invoicePage(doc, { number: invoiceNumber({ prefix: "INV", number: 7 }), reference: "ORD-1", issuedAt: "2026-06-01T00:00:00Z" });
  assert.ok(!html.includes("<script>x") && !html.includes("<b>Us") && html.includes("INV-0007") && html.includes("Hi<br>&lt;i&gt;"));
});
