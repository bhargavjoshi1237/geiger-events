import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const mock = "data:text/javascript,export const adminClient=()=>globalThis.__rules;";
registerHooks({
  resolve: (specifier, context, next) => (specifier === "@/lib/supabase/admin" ? { url: mock, shortCircuit: true } : next(specifier, context)),
});
const { cardRulesFor, saveEventCardRules } = await import("./card_rules.js");

function tables(rows) {
  const calls = [];
  globalThis.__rules = {
    from: (table) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => rows[table] instanceof Error ? { error: rows[table] } : { data: rows[table] || null } }) }),
      upsert: async (row) => (calls.push([table, "upsert", row.event_id, row.card_rules.checks.cvc]), {}),
      delete: () => ({ eq: async (_, id) => (calls.push([table, "delete", id]), {}) }),
    }),
  };
  return calls;
}
const event = { id: "e1", projectId: "p1" };
const cvc = async () => (await cardRulesFor(event)).checks.cvc;

test("an event follows its project until it has rules of its own", async () => {
  tables({ payment_settings: { card_rules: { checks: { cvc: "fail" } } } });
  assert.equal(await cvc(), "fail");
  tables({ payment_settings: { card_rules: { checks: { cvc: "fail" } } }, event_card_rules: { card_rules: {} } });
  assert.equal(await cvc(), "off");
  tables({});
  assert.equal(await cvc(), "off");
});

test("rules that can't be read are an error, never 'off'", async () => {
  tables({ event_card_rules: new Error("busy") });
  await assert.rejects(cardRulesFor(event), /busy/);
  tables({ payment_settings: new Error("busy") });
  await assert.rejects(cardRulesFor(event), /busy/);
});

test("going back to the project's rules removes the event's own", async () => {
  const calls = tables({});
  await saveEventCardRules({ eventId: "e1", projectId: "p1" }, { checks: { cvc: "strict" } }, "u1");
  await saveEventCardRules({ eventId: "e1", projectId: "p1" }, null, "u1");
  assert.deepEqual(calls, [["event_card_rules", "upsert", "e1", "strict"], ["event_card_rules", "delete", "e1"]]);
});
