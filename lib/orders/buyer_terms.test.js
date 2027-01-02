import test from "node:test";
import assert from "node:assert/strict";

import { offerEndsAt, offerStatus, payerOf, refundTerms, renameTerms, transferTerms } from "./buyer_terms.js";
import { disputeReason, disputeStatus } from "./dispute_rules.js";

const now = new Date("2026-06-01T12:00:00Z");
const event = (over = {}) => ({ date: "2026-06-20", timezone: "UTC", tickets: [{ id: "a", rules: {} }], ...over });
const order = (over = {}) => ({ total: 100, refunded_total: 0, status: "confirmed", metadata: { tierId: "a" }, ...over });

test("a refund follows the order policy, then the ticket type, then the project", () => {
  const project = { enabled: true, windowDays: 7, autoApprove: true };
  const plain = refundTerms(event({ refundSettings: project }), order(), { now });
  assert.deepEqual([plain.amount, plain.auto], [100, true]);
  assert.equal(refundTerms(event({ refundSettings: { enabled: false } }), order(), { now }).allowed, false);
  const typed = event({ refundSettings: project, tickets: [{ id: "a", rules: { refund: { refundable: false } } }] });
  assert.match(refundTerms(typed, order(), { now }).reason, /isn't refundable/);
  const policy = { selfService: true, refundPolicy: "full", refundApproval: "manual", refundWindowDays: 2 };
  const ruled = refundTerms({ ...typed, orderPolicy: policy }, order(), { now });
  assert.deepEqual([ruled.allowed, ruled.auto], [true, false]);
  assert.equal(refundTerms({ ...typed, orderPolicy: { ...policy, refundPolicy: "none" } }, order(), { now }).allowed, false);
});

test("the window closes on time and closed orders stay closed", () => {
  const settings = { refundSettings: { enabled: true, windowDays: 7 } };
  assert.match(refundTerms(event(settings), order(), { now: new Date("2026-06-13T00:00:01Z") }).reason, /7 days before/);
  assert.equal(refundTerms(event(settings), order({ refunded_total: 100 }), { now }).allowed, false);
  assert.equal(refundTerms(event(settings), order({ refunded_total: 40 }), { now }).amount, 60);
  assert.equal(refundTerms(event(settings), order({ total: 0 }), { now }).allowed, false);
});

test("on a payment plan only what has been paid so far can go back", () => {
  const settings = { refundSettings: { enabled: true, autoApprove: true } };
  assert.equal(refundTerms(event(settings), order({ paid_total: 20 }), { now }).amount, 20);
  assert.equal(refundTerms(event(settings), order({ paid_total: 20, refunded_total: 20 }), { now }).allowed, false);
});

test("payment fees are kept only when Stripe's real fee is known", () => {
  const settings = { refundSettings: { enabled: true, autoApprove: true, feeHandling: "deduct" } };
  const known = refundTerms(event(settings), order(), { fee: 3.2, now });
  assert.deepEqual([known.amount, known.auto], [96.8, true]);
  assert.equal(refundTerms(event(settings), order(), { now }).auto, false);
});

test("transfers: name lock and resale rules first, then the policy, then the project", () => {
  const settings = { enabled: true, feeType: "percent", feeAmount: 5, deadlineDays: 2 };
  const terms = (over, at = now) => transferTerms(event({ transferSettings: settings, ...over }), order(), { now: at });
  assert.deepEqual([terms({}).fee, terms({}).approval], [5, false]);
  assert.equal(terms({ resaleRule: { nameLockRequired: true, transferPolicy: "open" } }).allowed, false);
  assert.equal(terms({ resaleRule: { transferPolicy: "organizer-approval" } }).approval, true);
  assert.equal(terms({ orderPolicy: { allowTicketTransfer: false } }).allowed, false);
  assert.equal(terms({ ticketRules: { transfer: true }, orderPolicy: { allowTicketTransfer: false } }).allowed, true);
  assert.equal(terms({}, new Date("2026-06-19T00:00:00Z")).allowed, false);
  assert.equal(transferTerms(event(), order(), { now }).allowed, false);
});

test("an offer runs for a week, or until transfers close, and is over the moment its time is", () => {
  assert.equal(offerEndsAt(event(), { now }).toISOString(), "2026-06-08T12:00:00.000Z");
  assert.ok(offerEndsAt(event({ date: "2026-06-05", transferSettings: { deadlineDays: 2 } }), { now }) <= new Date("2026-06-03T23:59:59Z"));
  const row = { status: "Offered", expires_at: "2026-06-01T12:00:00Z" };
  assert.equal(offerStatus(row, now), "Expired");
  assert.equal(offerStatus(row, new Date("2026-06-01T11:59:59Z")), "Offered");
  assert.equal(offerStatus({ ...row, status: "Pending" }, now), "Pending");
});

test("the person who paid stays the payer when the ticket moves on", () => {
  assert.equal(payerOf({ buyer_email: "new@x.io", metadata: { paidBy: { email: "old@x.io" } } }), "old@x.io");
  assert.equal(payerOf({ buyer_email: "guest@x.io", metadata: { group: { organizer: "boss@x.io" }, paidBy: { email: "guest@x.io" } } }), "boss@x.io");
  assert.equal(payerOf({ buyer_email: "ann@x.io" }), "ann@x.io");
});

test("names change only where the policy allows it", () => {
  assert.equal(renameTerms(event({ orderPolicy: { allowNameChange: true } }), order()).allowed, true);
  assert.equal(renameTerms(event(), order()).allowed, false);
});

test("Stripe's dispute words", () => {
  assert.deepEqual(["needs_response", "warning_under_review", "won", "lost", "new_word"].map(disputeStatus), ["Needs response", "Under review", "Won", "Lost", "Needs response"]);
  assert.equal(disputeReason("bank_cannot_process"), "Bank cannot process");
});
