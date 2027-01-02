import test from "node:test";
import assert from "node:assert/strict";

import { eventChanges, guestEmail, GUEST_EMAIL_KINDS, joinLink } from "./copy.js";
import { sendOutcome, skipReason } from "./rules.js";

const now = new Date("2026-12-20T12:00:00Z");
const event = { id: "e1", name: "Gala <b>", status: "On Sale", type: "In-person", event_date: "2026-12-30", event_time: "19:00", timezone: "Europe/London", venue: "Hall", city: "Leeds", metadata: {} };
const mail = (kind, ref = {}) => ({ kind, ref, to_email: "a@x.io", send_after: "2026-12-20T11:59:00Z" });
const why = (kind, context, ref) => skipReason(mail(kind, ref), { event, now, ...context });

test("a registration email goes out only while the registration still says so", () => {
  const registration = { status: "Pending" };
  assert.equal(why("registration_pending", { registration }), "");
  assert.equal(why("registration_pending", { registration: { status: "Confirmed" } }), "status moved on");
  assert.equal(why("registration_confirmed", { registration: { status: "Confirmed" } }), "");
  assert.equal(why("registration_confirmed", { registration: null }), "registration gone");
});

test("a guest with an order already has their ticket email", () => {
  const registration = { status: "Confirmed" };
  assert.equal(why("registration_confirmed", { registration, orders: [{ id: "o1" }] }), "covered by the ticket email");
  assert.equal(why("registration_confirmed", { registration, orders: [{ id: "o1", cancelled_at: "2026-12-01" }] }), "");
});

test("someone whose place came with an order isn't also told they were approved", () => {
  const registration = { status: "Confirmed" };
  const approved = (orders) => skipReason({ ...mail("registration_approved"), created_at: "2026-12-20T11:54:00Z" }, { event, now, registration, orders });
  assert.equal(approved([{ id: "o1", created_at: "2026-12-20T11:53:00Z" }]), "covered by the ticket email");
  assert.equal(approved([{ id: "o1", created_at: "2026-12-10T10:00:00Z" }]), "");
  assert.equal(approved([]), "");
});

test("the event's own switches are respected", () => {
  const off = { ...event, metadata: { rsvp: { sendConfirmation: false }, waitlistRules: { notify: false } } };
  assert.match(why("registration_confirmed", { event: off, registration: { status: "Confirmed" } }), /off for this event/);
  assert.match(why("registration_approved", { event: off, registration: { status: "Confirmed" } }, { previous: "Waitlisted" }), /off for this event/);
  assert.equal(why("registration_approved", { event: off, registration: { status: "Confirmed" } }, { previous: "Pending" }), "");
});

test("a cancellation that was taken back isn't announced, and nothing else follows a real one", () => {
  assert.equal(why("event_cancelled", {}), "event is back on");
  const cancelled = { ...event, status: "Cancelled" };
  assert.equal(why("event_cancelled", { event: cancelled }), "");
  assert.equal(why("event_reminder", { event: cancelled, orders: [{ id: "o1" }] }), "event cancelled");
});

test("a change that was put back isn't announced", () => {
  assert.equal(why("event_updated", {}, { before: { venue: "Hall" } }), "changed back");
  assert.equal(why("event_updated", {}, { before: { venue: "Barn" } }), "");
});

test("a reminder skips people who just booked or cancelled", () => {
  const due = "2026-12-20T10:00:00Z";
  assert.equal(why("event_reminder", { orders: [{ created_at: "2026-12-01T00:00:00Z" }] }, { due }), "");
  assert.equal(why("event_reminder", { orders: [{ created_at: "2026-12-20T11:00:00Z" }] }, { due }), "just booked");
  assert.equal(why("event_reminder", { orders: [{ created_at: "2026-12-01T00:00:00Z", status: "cancelled" }] }, { due }), "no longer booked");
});

test("mail that waited two days is dropped", () => {
  assert.equal(skipReason({ ...mail("refund_requested"), send_after: "2026-12-17T00:00:00Z" }, { event, now }), "too late");
});

test("a failed send is tried again later, five times at most", () => {
  assert.equal(sendOutcome({ ok: true, id: "m1" }, 1, now).status, "sent");
  assert.equal(sendOutcome({ skipped: true }, 1, now).status, "skipped");
  const retry = sendOutcome({ ok: false, error: "not_configured" }, 1, now);
  assert.deepEqual([retry.status, retry.last_error, retry.send_after], ["queued", "not_configured", "2026-12-20T12:02:00.000Z"]);
  assert.equal(sendOutcome({ ok: false, error: "down" }, 5, now).status, "failed");
});

test("only a real join link on an online event counts", () => {
  const online = (link, type = "Online") => joinLink({ type, metadata: { hybrid: { joinLink: link } } });
  assert.equal(online("https://zoom.us/j/1"), "https://zoom.us/j/1");
  assert.equal(online("https://geiger.events/live/gala"), "");
  assert.equal(online("https://zoom.us/j/1", "In-person"), "");
  assert.equal(joinLink({ type: "Hybrid", hybrid: { joinLink: "https://meet.x/1" } }), "https://meet.x/1");
});

test("what changed is named with the old and new details", () => {
  const changes = eventChanges({ venue: "Barn", event_time: "19:00" }, event);
  assert.deepEqual(changes, [["Where", "Barn, Leeds", "Hall, Leeds"]]);
});

test("every kind renders, and names are escaped", () => {
  const online = { ...event, type: "Online", metadata: { hybrid: { joinLink: "https://zoom.us/j/1" } } };
  for (const kind of GUEST_EMAIL_KINDS) {
    const out = guestEmail(kind, { event: online, name: event.name, guestName: "Ada", eventUrl: "https://x.io/e/e1", accessUrl: "https://x.io/e/e1?pass=1", changes: [["Where", "A", "B"]], amount: "$5.00" });
    assert.ok(out.subject && out.html.includes("Hi Ada,"), kind);
    assert.ok(!out.html.includes("<b>"), kind);
    assert.ok(!/undefined|null/.test(out.html), kind);
  }
  assert.ok(guestEmail("event_reminder", { event: online, name: "G", eventUrl: "u" }).html.includes("https://zoom.us/j/1"));
  assert.ok(!guestEmail("registration_pending", { event: online, name: "G", eventUrl: "u" }).html.includes("zoom.us"));
  assert.equal(guestEmail("other", {}), null);
});
