import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(/^\.\.?\/[^.]+$/.test(specifier) ? `${specifier}.js` : specifier, context);
  },
});
const { resolveTemplate } = await import("./render.js");
const { groupByTemplate } = await import("../../components/internal/screens/checkin/badge/print.js");

const templates = [
  { id: "classic", isDefault: true },
  { id: "press", roles: ["Press"] },
  { id: "vip", tiers: ["VIP"] },
  { id: "fight", tiers: [] },
];
const pick = (...args) => resolveTemplate(templates, ...args)?.id;

test("an event's own design beats the project default", () => {
  assert.equal(pick("General", "Attendee", "fight"), "fight");
});

test("a design bound to a role or ticket still beats the event's design", () => {
  assert.equal(pick("VIP", "Attendee", "fight"), "vip");
  assert.equal(pick("VIP", "Press", "fight"), "press");
});

test("no event design, or a deleted one, falls back to the project default", () => {
  assert.equal(pick("General", "Attendee"), "classic");
  assert.equal(pick("General", "Attendee", ""), "classic");
  assert.equal(pick("General", "Attendee", "gone"), "classic");
});

test("printing groups attendees onto the event's design", () => {
  const groups = groupByTemplate(templates, [{ tier: "General" }, { tier: "VIP" }, { tier: "" }], "fight");
  assert.deepEqual(groups.map((g) => [g.template.id, g.attendees.length]), [["fight", 2], ["vip", 1]]);
});
