import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import { embedDocument, embedLook, embedOffer, embedScript, embedSnippet } from "./embed.js";

const NOW = new Date("2026-12-24T12:00:00Z");
const show = (over = {}) => ({
  id: "e1", name: "Winter show", status: "On sale", type: "In-person", date: "2027-01-10", time: "18:30", timezone: "Europe/London", venue: "Hall", city: "Leeds",
  tickets: [{ id: "a", name: "Standard", price: 20 }, { id: "b", name: "VIP", price: 50 }], payments: { currency: "gbp" }, ...over,
});

test("the button and price follow what's on sale", () => {
  const offer = embedOffer(show(), NOW);
  assert.deepEqual([offer.label, offer.price, offer.amount, offer.closed], ["Get Tickets", "From {price}", "£20", false]);
  assert.equal(embedOffer(show({ tickets: [{ id: "a", price: 0 }] }), NOW).price, "Free");
  assert.equal(embedOffer(show({ capacity: 10, sold: 10 }), NOW).label, "Sold out");
  assert.equal(embedOffer(show({ status: "Ended" }), NOW).closed, true);
  assert.equal(embedOffer(show({ tickets: [] }), NOW).label, "RSVP");
  assert.equal(embedOffer(show({ tickets: [], placesLeft: 0 }), NOW).label, "Join The Waitlist");
  assert.equal(embedOffer(show({ tickets: [], placesLeft: 0, rsvp: { waitlist: false } }), NOW).label, "Fully booked");
  // A hidden ticket's price isn't advertised.
  assert.equal(embedOffer(show({ tickets: [{ id: "a", price: 5, rules: { visibility: "hidden" } }, { id: "b", price: 50 }] }), NOW).price, "£50");
});

test("nothing an organizer types can break out of the widget", () => {
  const html = embedDocument(show({ name: `<script>alert(1)</script>"x`, coverUrl: `https://x.test/a.png" onerror="x`, venue: "<b>" }), { type: "card", theme: "dark", url: "../e1", now: NOW });
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes('" onerror="'));
  assert.ok(!html.includes("<b>"));
  assert.ok(embedDocument(show({ coverUrl: "javascript:alert(1)" }), { type: "card", theme: "dark", url: "../e1", now: NOW }).indexOf("javascript:") === -1);
});

test("the saved look is used unless the website asks for another", () => {
  assert.deepEqual(embedLook({}), { type: "card", theme: "light" });
  assert.deepEqual(embedLook({ embed: { type: "button", theme: "dark" } }), { type: "button", theme: "dark" });
  assert.deepEqual(embedLook({ embed: { type: "button" } }, { type: "card", theme: "pink" }), { type: "card", theme: "light" });
});

test("a locked event gives nothing away", () => {
  const html = embedDocument({ id: "e1", locked: "password", name: "Secret" }, { type: "card", theme: "light", url: "../e1", now: NOW });
  assert.ok(!html.includes("Secret"));
  assert.match(html, /Private event/);
});

test("the script turns the pasted code into a frame", () => {
  const code = embedSnippet({ id: "e1", name: "Winter <show>", url: "https://geiger.studio/events/e/e1", scriptUrl: "https://geiger.studio/events/e/embed.js" });
  assert.match(code, /data-geiger-event="e1"/);
  assert.ok(!code.includes("<show>"));
  const attrs = { "data-geiger-event": "e1" };
  const el = { textContent: "Winter", getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, appendChild(f) { this.frame = f; } };
  const listeners = {};
  const frame = () => ({ style: {}, attrs: {}, contentWindow: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; } });
  const document = { readyState: "complete", currentScript: { src: "https://geiger.studio/events/e/embed.js" }, querySelectorAll: () => [el], createElement: frame, addEventListener() {} };
  const window = {};
  const run = () => vm.runInNewContext(embedScript("https://fallback.test/e"), { window, document, URL, addEventListener: (k, fn) => { listeners[k] = fn; } });
  run();
  run();
  assert.equal(el.frame.src, "https://geiger.studio/events/e/e1/embed");
  assert.equal(window.__geigerEmbeds.length, 1);
  listeners.message({ origin: "https://evil.test", source: el.frame.contentWindow, data: { geigerEmbed: true, height: 999 } });
  assert.notEqual(el.frame.style.height, "999px");
  listeners.message({ origin: "https://geiger.studio", source: el.frame.contentWindow, data: { geigerEmbed: true, height: 320 } });
  assert.equal(el.frame.style.height, "320px");
});
