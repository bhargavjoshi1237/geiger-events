import test from "node:test";
import assert from "node:assert/strict";
import { waitlistEmail } from "./copy.js";

const event = { name: "Gala <Night>", timezone: "America/New_York" };
const entry = { name: "Ada & Co", place: 3, quantity: 2, ticket_name: "Adult", amount: 40, currency: "usd", hold_until: "2027-02-03T00:00:00Z", offer_until: "2027-02-02T23:30:00Z" };
const url = "https://x.test/e/1/waitlist?t=abc";
const KINDS = ["joined", "link", "may_hold", "held", "offered", "offer_ended", "hold_ended", "charge_failed"];

test("every message names the event, links to the guest's page and keeps names from breaking the email", () => {
  for (const kind of KINDS) {
    const { subject, html } = waitlistEmail(kind, { entry, event, url });
    assert.match(subject, /Gala <Night>/, kind);
    assert.ok(html.includes("waitlist?t=abc"), kind);
    assert.ok(!html.includes("Gala <Night>") && !html.includes("Ada & Co"), kind);
    assert.ok(!/—|undefined|null|NaN/.test(subject + html), kind);
  }
});

test("times are in the event's own timezone, and a held amount is named", () => {
  assert.match(waitlistEmail("offered", { entry, event, url }).html, /Feb 2 · 6:30 PM/);
  const held = waitlistEmail("held", { entry, event, url }).html;
  assert.match(held, /\$40\.00/);
  assert.match(held, /Feb 2 · 7:00 PM/);
  assert.match(held, /haven&#39;t been charged|haven't been charged/);
});

test("a guest with no known place isn't given a number", () => {
  assert.ok(!/number/.test(waitlistEmail("joined", { entry: { ...entry, place: null }, event, url }).html));
});
