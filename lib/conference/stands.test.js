import assert from "node:assert/strict";
import test from "node:test";

import { standVideo, standsOf } from "./stands.js";

const event = { id: "e1", metadata: { sponsorIds: ["s1"] } };
const sponsors = [
  { id: "s1", name: "Northwind", config: { description: "Own words", contactEmail: "Ana@north.test", contactName: "Ana", amount: 9000, packageId: "p1", website: "north.test" } },
  { id: "s2", name: "Not at this event", config: {} },
];
const packages = [{ id: "p1", config: { tier: "Gold" } }];
const rooms = [
  { id: "r1", name: "Lounge", status: "Live", config: { eventId: "e1", sponsorId: "s1", description: "Room words", ctaUrl: "north.test/demo" } },
  { id: "r2", name: "Closed", status: "Draft", config: { eventId: "e1", sponsor: "Hidden" } },
];
const booth = (id, over) => ({ id, event_id: "e1", status: "sold", exhibitor_name: "", exhibitor_email: "", released_at: null, booth: { code: id.toUpperCase() }, ...over });

test("only this event's sponsors, open rooms and live booths are shown", () => {
  const stands = standsOf({
    event, sponsors, packages, rooms,
    exhibitors: [{ id: "x1", name: "Contoso", config: { eventId: "e1", contactEmail: "c@contoso.test" } }, { id: "x2", name: "Left", config: { eventId: "e1", contactEmail: "gone@x.test" } }],
    assignments: [booth("a1", { exhibitor_email: "ana@north.test" }), booth("a2", { exhibitor_email: "C@contoso.test" }), booth("a3", { exhibitor_email: "gone@x.test", released_at: "2026-01-01" }), booth("a4", { exhibitor_name: "Walk-in Co" }), booth("a5", { status: "blocked", exhibitor_name: "x" }), booth("a6", { event_id: "e2", exhibitor_name: "Elsewhere" })],
  });
  assert.deepEqual(stands.map((s) => [s.name, s.kind, s.booths]), [["Northwind", "sponsor", ["A1"]], ["Contoso", "exhibitor", ["A2"]], ["Walk-in Co", "exhibitor", ["A4"]]]);
  assert.equal(stands[0].description, "Own words");
  assert.equal(stands[0].cta.url, "https://north.test/demo");
  assert.equal(stands[0].tier, "Gold");
});

test("contact people and amounts never reach the page", () => {
  const out = JSON.stringify(standsOf({ event, sponsors, packages, rooms }));
  for (const secret of ["ana@", "Ana", "9000", "Hidden"]) assert.ok(!out.includes(secret), secret);
});

test("only known video sites are played in the page", () => {
  assert.equal(standVideo("https://youtu.be/abc").type, "iframe");
  assert.equal(standVideo("https://evil.test/embed/x").type, "link");
  assert.equal(standVideo("https://cdn.test/a.mp4").type, "video");
  assert.equal(standVideo("javascript:alert(1)"), null);
});
