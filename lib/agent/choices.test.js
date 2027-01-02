import test from "node:test";
import assert from "node:assert/strict";

import { runCall, undoCalls } from "./run.js";
import { EVENT, PROJECT, SESSION, TURN, fakeAccess, fakeEventDb } from "./testing/fake_event_db.js";
import { gala } from "./testing/gala.js";

const NOW = new Date("2026-12-30T12:00:00Z");
const record = (id, module, name, config, more = {}) => ({ id, project_id: PROJECT, module, name, config, deleted_at: null, ...more });
const RECORDS = {
  ticketing_records: [
    record("type-early", "ticket_type", "Early", { sales: { mode: "window", startAt: "2027-01-10T09:00", endAt: "2027-03-01" }, minPerOrder: 2, maxPerOrder: 6, refund: { refundable: true, cutoffDays: 14 }, accessCode: { enabled: true, code: "secret-code" } }),
    record("type-plain", "ticket_type", "Plain", { sales: { mode: "always", endAt: "2027-03-01" }, maxPerOrder: 0 }),
    record("type-gone", "ticket_type", "Gone", {}, { deleted_at: "2026-12-01" }),
    record("type-other", "ticket_type", "Other project", {}, { project_id: "another" }),
  ],
  conference_records: [
    record("sp-1", "speaker", "Ada Hart", { title: "Chef", company: "Mill", email: "secret@speaker.example" }, { status: "Confirmed" }),
    record("sp-2", "speaker", "Ben Cole", {}, { status: "Declined" }),
  ],
};

let calls = 0;
function setup({ patch, metadata, records = RECORDS } = {}) {
  const db = fakeEventDb([gala(patch, metadata)], { records });
  const deps = fakeAccess(db);
  return {
    run: (name, input) => runCall({}, { eventId: EVENT, sessionId: SESSION, turn: TURN, call: { id: `c-${(calls += 1)}`, name, input } }, deps, NOW),
    meta: () => db.tables.events[0].metadata,
    undo: (id) => undoCalls({}, { eventId: EVENT, sessionId: SESSION, changeIds: [id] }, deps),
  };
}
async function refused(result, pattern) {
  const { content, isError, change } = await result;
  assert.equal(isError, true, content);
  assert.match(content, pattern);
  assert.equal(change, null);
}

test("sale dates, order limits and refunds are found as the project's ticket types", async () => {
  const { content } = await setup().run("find_settings", { search: "sale dates" });
  assert.match(content, /type-early \(Early: on sale from 10 January 2027, 09:00, sales end 1 March 2027, at least 2 per order, at most 6 per order, refunds until 14 days before, needs a code\)/);
  assert.match(content, /type-plain \(Plain: no refunds\)/);
  assert.doesNotMatch(content, /secret|type-gone|type-other/);
});

test("a ticket takes one of the project's types, and can lose it again", async () => {
  const t = setup();
  const change = (ticketTypeId) => t.run("update_list", { id: "event.tickets", change: [{ id: "t2", ticketTypeId }] });
  assert.match((await change("Early")).content, /ticket type Early/);
  assert.equal(t.meta().tickets[1].ticketTypeId, "type-early");
  assert.equal(t.meta().tickets[1].color, "#ff0000");
  assert.match((await t.run("read_event", {})).content, /ticketTypeId: Early/);
  await refused(change("type-other"), /ticketTypeId must be id of one/);
  await change("");
  assert.equal(t.meta().tickets[1].ticketTypeId, null);
  const added = await t.run("update_list", { id: "event.tickets", add: [{ name: "Group", price: 20, qty: 50, ticketTypeId: "type-plain" }] });
  assert.match(added.content, /Group: .*, ticket type Plain/);
  assert.equal(t.meta().tickets.at(-1).ticketTypeId, "type-plain");
});

test("speakers come from the project's own list, in the order given", async () => {
  const t = setup();
  const choose = (ids) => t.run("update_settings", { id: "event.speakers", values: { ids } });
  const { content, change } = await choose(["sp-2", "Ada Hart"]);
  assert.match(content, /Speakers: Ben Cole, Ada Hart/);
  assert.deepEqual(t.meta().speakerIds, ["sp-2", "sp-1"]);
  await refused(choose(["Somebody else"]), /sp-1 \(Ada Hart: Chef, Mill\); sp-2 \(Ben Cole: declined, so never shown\)/);
  await t.undo(change.id);
  assert.equal(t.meta().speakerIds, undefined);
  await refused(setup({ records: {} }).run("update_settings", { id: "event.speakers", values: { ids: ["sp-1"] } }), /the project has none/);
});

test("the page takes a translation, text by text, and says what is left", async () => {
  const t = setup();
  const first = await t.run("translate_page", { language: "Spanish", name: "Gala de verano", items: [{ list: "schedule", id: "sch_2", title: "Cena" }, { list: "faq", id: "faq_1", q: "¿Hay aparcamiento?", a: "Sí." }] });
  assert.match(first.content, /Spanish added: 4 of \d+ texts translated/);
  assert.match(first.content, /Still in the original: summary, description, schedule sch_1, schedule sch_2/);
  assert.deepEqual(t.meta().languages.map((l) => [l.locale, l.isDefault]), [["en-GB", true], ["es-ES", false]]);
  assert.equal(t.meta().faq[0].id, "faq_1");
  assert.deepEqual(t.meta().translations["es-ES"].faq, { faq_1: { q: "¿Hay aparcamiento?", a: "Sí." } });

  await t.run("translate_page", { language: "Spanish", summary: "Una noche junto al río." });
  assert.equal(t.meta().translations["es-ES"].name, "Gala de verano");
  assert.match((await t.run("read_event", {})).content, /Languages: written in English; also in Spanish, 5 of/);
  assert.match((await t.run("read_settings", { ids: ["event.languages"] })).content, /summary: An evening by the river\./);
  assert.match((await t.run("find_settings", { search: "translate" })).content, /translate_page/);

  await t.run("translate_page", { language: "Spanish", remove: true });
  assert.deepEqual(t.meta().languages.map((l) => l.locale), ["en-GB"]);
  assert.equal(t.meta().translations["es-ES"].name, "Gala de verano");
});

test("a translation is refused when it can't be kept", async () => {
  const t = setup();
  const put = (input) => t.run("translate_page", { language: "French", ...input });
  await refused(put({}), /Send the translated texts/);
  await refused(put({ items: [{ list: "guests", id: "gst_1", name: "x" }] }), /one of faq, schedule, highlights/);
  await refused(put({ items: [{ list: "schedule", id: "nope", title: "x" }] }), /no item "nope"/);
  await refused(put({ items: [{ list: "schedule", id: "sch_1", time: "20:00" }] }), /takes title and description/);
  await refused(put({ remove: true }), /isn't in French/);
  await refused(t.run("translate_page", { language: "English", name: "Gala" }), /written in English/);
  await put({ written: true });
  assert.deepEqual(t.meta().languages.map((l) => [l.locale, l.isDefault]), [["fr-FR", true]]);
});

test("a repeat rule is saved for the person to start, and never with a day nobody chose", async () => {
  const t = setup({ metadata: { recurring: undefined } });
  const set = (values) => t.run("update_settings", { id: "event.recurring", values });
  assert.match((await set({ freq: "monthly", monthlyOn: "weekday" })).content, /doesn't repeat yet.*Start Repeating/);
  assert.deepEqual(t.meta().recurring.days, []);
  assert.equal(t.meta().recurring.active, undefined);
  await refused(set({ ends: "on" }), /needs until/);
  await refused(set({ active: true }), /has no "active"/);
  assert.match((await setup({ metadata: { recurring: { active: true, freq: "weekly" } } }).run("update_settings", { id: "event.recurring", values: { interval: 2 } })).content, /repeating now/);
  await refused(setup({ metadata: { occurrence: { sourceId: "x" } } }).run("update_settings", { id: "event.recurring", values: { interval: 2 } }), /one date of a repeating event/);
});

test("a question can offer choices, and never without them", async () => {
  const t = setup();
  const add = (item) => t.run("update_list", { id: "event.questions", add: [item] });
  await refused(add({ label: "Shirt size", type: "select" }), /at least two choices/);
  await add({ label: "Shirt size", type: "Dropdown", options: ["S", "M"], required: true });
  const { id, ...question } = t.meta().questions.at(-1);
  assert.match(id, /^q_/);
  assert.deepEqual(question, { label: "Shirt size", type: "select", required: true, options: ["S", "M"] });
  assert.match((await t.run("read_event", {})).content, /Shirt size; type: Dropdown; options: S, M/);
});

test("the waiting room and an empty seat hold can be set", async () => {
  const t = setup();
  await t.run("update_settings", { id: "event.waitingRoom", values: { enabled: true, startsAt: "2027-01-10T10:00" } });
  assert.equal(t.meta().waitingRoom.startsAt, "2027-01-10T10:00");
  await refused(t.run("update_settings", { id: "event.waitingRoom", values: { startsAt: "soon" } }), /date and time/);
  await t.run("update_settings", { id: "event.seating", values: { holdMinutes: 15 } });
  await t.run("update_settings", { id: "event.seating", values: { holdMinutes: "" } });
  assert.equal(t.meta().seating.holdMinutes, null);
});
