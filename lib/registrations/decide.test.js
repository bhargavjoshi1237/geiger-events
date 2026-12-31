import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  sonner: js("const say=(k)=>(t)=>globalThis.__desk.toasts.push([k,t]);export const toast={success:say('success'),error:say('error'),warning:say('warning')};"),
  "@/lib/supabase/registrations": js("export const updateRegistration=async(id,p)=>{globalThis.__desk.saved.push([id,p]);return{id,...p};};"),
  "@/lib/playground/mode": js("export const isPlaygroundActive=()=>globalThis.__desk.playground;"),
};
registerHooks({
  resolve: (specifier, context, next) => (Object.hasOwn(mocks, specifier) ? { url: mocks[specifier], shortCircuit: true } : next(specifier, context)),
});
const { changeStatus } = await import("./decide.js");

let desk, outcomes;
beforeEach(() => {
  outcomes = {};
  desk = globalThis.__desk = { toasts: [], saved: [], asked: [], undone: [], shown: [], playground: false };
  globalThis.fetch = async (url, { body }) => {
    const { registrationId } = JSON.parse(body);
    desk.asked.push([url.split("/api/")[1], registrationId]);
    if (outcomes[registrationId] === "down") throw new Error("offline");
    return { ok: true, json: async () => ({ ok: true, outcome: outcomes[registrationId] || "none" }) };
  };
});
const waiting = (id) => ({ id, name: id, email: `${id}@x.test`, status: "Waitlisted" });
const promote = (...ids) =>
  changeStatus(ids.map(waiting), "Confirmed", { undo: (list) => desk.undone.push(...list.map((r) => r.id)), onSaved: (r) => desk.shown.push([r.id, r.status]) });

test("someone who picked no ticket is confirmed and emailed, as before", async () => {
  await promote("ann");
  assert.deepEqual(desk.saved, [["ann", { status: "Confirmed", waitlistPosition: null }]]);
  assert.deepEqual(desk.asked.map(([path]) => path), ["registrations/promote", "registrations/approval-email"]);
});

test("a held card is charged and the guest shows as confirmed, without a second email", async () => {
  outcomes.ann = "booked";
  await promote("ann");
  assert.deepEqual([desk.saved, desk.shown, desk.asked.length], [[], [["ann", "Confirmed"]], 1]);
});

test("a guest who still has to pay stays on the list and the organiser is told", async () => {
  outcomes.ann = "offered";
  await promote("ann");
  assert.deepEqual([desk.undone, desk.saved], [["ann"], []]);
  assert.match(desk.toasts[0][1], /offered/);
});

test("each thing that can go wrong puts the guest back and says why", async () => {
  Object.assign(outcomes, { full: "full", bad: "failed", lost: "down" });
  await promote("full", "bad", "lost");
  assert.deepEqual(desk.undone.sort(), ["bad", "full", "lost"]);
  const text = desk.toasts.map(([, t]) => t).join(" | ");
  assert.match(text, /places left/);
  assert.match(text, /card/);
  assert.match(text, /Couldn't update lost/);
});

test("nothing is charged in the playground, or for any other change", async () => {
  desk.playground = true;
  await promote("ann");
  desk.playground = false;
  await changeStatus([waiting("bob")], "Cancelled");
  assert.ok(!desk.asked.some(([path]) => path === "registrations/promote"));
});
