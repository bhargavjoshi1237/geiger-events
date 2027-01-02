import assert from "node:assert/strict";
import test from "node:test";

import { approvalEmail, guestMessageEmail, itemName, lowStockEmail, teamReplyEmail } from "./copy.js";

const url = "https://x.test/events/go";
const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `Guest ${i + 1}`, email: `g${i + 1}@x.test` }));

test("one request is named, many are counted and the list stays short", () => {
  assert.equal(approvalEmail({ eventName: "Gala", people: [{ email: "ada@x.test" }], url }).subject, "ada@x.test is waiting for your approval: Gala");
  const many = approvalEmail({ eventName: "Gala", people: people(1234), url });
  assert.equal(many.subject, "1,234 people are waiting for your approval: Gala");
  assert.match(many.html, /Guest 10, g10@x\.test/);
  assert.doesNotMatch(many.html, /Guest 11,/);
  assert.match(many.html, /and 1,224 more/);
});

test("what a guest or the team wrote can't add markup, and long messages are cut", () => {
  const mail = guestMessageEmail({ name: "<b>Ada</b>", subject: "Hi", text: `<img src=x>${"a".repeat(2000)}`, url });
  assert.doesNotMatch(mail.html, /<img|<b>Ada/);
  assert.match(mail.html, /a…</);
  assert.doesNotMatch(teamReplyEmail({ subject: "Hi", text: "<script>", url }).html, /<script>/);
});

test("the guest sees who answered", () => {
  assert.equal(teamReplyEmail({ organizer: "Acme", subject: "Parking", text: "Yes", url }).subject, "Acme answered: Parking");
  assert.equal(teamReplyEmail({ subject: "Parking", text: "Yes", url }).subject, "The organiser answered: Parking");
});

test("low stock names the item and how many are left", () => {
  assert.equal(itemName({ name: "Tee M", variant_label: "M" }, { name: "Tee" }), "Tee, M");
  assert.equal(itemName({}), "An item");
  assert.equal(lowStockEmail({ item: "Tee, M", onHand: 4, reorderAt: 5, url }).subject, "Running low: Tee, M (4 left)");
  assert.equal(lowStockEmail({ item: "Tee", onHand: 0, reorderAt: 5, url }).subject, "Running low: Tee (none left)");
});
