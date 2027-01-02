import assert from "node:assert/strict";
import test from "node:test";

import { pageSecret } from "../page_access/cookie.js";
import { answersByQuestion, asksAttendance, attendanceLeft, dayEdge, guestLimit, questionsToAsk, readAnswer, rsvpClosed, rsvpError, takesRsvp } from "./rules.js";
import { readSignedId } from "../page_access/signed_id.js";
import { readRsvpToken, rsvpToken } from "./token.js";

const event = (over = {}) => ({ status: "Published", timezone: "America/New_York", ...over });
const ada = { name: "Ada", email: "Ada@x.test" };

test("an event with anything to buy or choose goes through checkout", () => {
  assert.equal(takesRsvp(event()), true);
  for (const over of [{ tickets: [{}] }, { bundles: [{}] }, { slots: [{}] }, { offerings: [{}] }, { hasSales: true }, { donation: { enabled: true } }, { seating: { seatMapId: "m" } }]) {
    assert.equal(takesRsvp(event(over)), false, JSON.stringify(over));
  }
});

test("the deadline day is still open, by the event's own clock", () => {
  const e = event({ rsvp: { deadline: "2026-03-07" } });
  assert.equal(rsvpClosed(e, new Date("2026-03-08T04:59:00Z")), "");
  assert.equal(rsvpClosed(e, new Date("2026-03-08T05:00:00Z")), "deadline");
});

test("a day has 23 hours when the clocks go forward and 25 when they go back", () => {
  const hours = (day) => (dayEdge(day, "America/New_York", true) - dayEdge(day, "America/New_York")) / 3_600_000;
  assert.deepEqual([hours("2026-03-08"), hours("2026-07-01"), hours("2026-11-01")], [23, 24, 25]);
});

test("RSVPs close when they're off, the event is over, or the form's window says so", () => {
  const now = new Date("2026-06-10T12:00:00Z");
  assert.equal(rsvpClosed(event({ rsvp: { enabled: false } }), now), "off");
  assert.equal(rsvpClosed(event({ status: "Ended" }), now), "ended");
  assert.equal(rsvpClosed(event({ registrationForm: { opensAt: "2026-06-11" } }), now), "early");
  assert.equal(rsvpClosed(event({ registrationForm: { closesAt: "2026-06-09" } }), now), "late");
  assert.equal(rsvpClosed(event({ registrationForm: { opensAt: "2026-06-10", closesAt: "2026-06-10" } }), now), "");
});

test("a yes needs a name and an address; plus-ones follow the limit and need names", () => {
  assert.match(readAnswer(event(), { email: "a@x.test" }).problem, /name/);
  assert.match(readAnswer(event(), { name: "Ada", email: "nope" }).problem, /email/);
  assert.match(readAnswer(event(), { ...ada, plusOnes: [{ name: "Kit" }] }).problem, /doesn't allow/);
  const open = event({ rsvp: { allowGuests: true, maxGuests: 2 } });
  assert.match(readAnswer(open, { ...ada, plusOnes: [{ name: "Kit" }, { name: " " }] }).problem, /guest 2/);
  assert.match(readAnswer(open, { ...ada, plusOnes: [{}, {}, {}] }).problem, /up to 2 guests/);
  assert.deepEqual(readAnswer(open, { ...ada, plusOnes: [{ name: "Kit", role: "admin" }] }).value.plusOnes, [{ name: "Kit", email: "" }]);
  assert.equal(readAnswer(event({ rsvp: { allowGuests: true, collectGuestNames: false } }), { ...ada, plusOnes: [{}] }).problem, undefined);
});

test("a form's group sign-up allows the rest of the group", () => {
  assert.equal(guestLimit(event({ registrationForm: { group: true, groupMax: 6 } })), 5);
  assert.equal(guestLimit(event({ rsvp: { allowGuests: true, maxGuests: 8 }, registrationForm: { group: true, groupMax: 6 } })), 8);
  assert.equal(guestLimit(event()), 0);
});

test("maybe can be turned off, and a no asks nothing else", () => {
  assert.equal(readAnswer(event(), { ...ada, response: "maybe" }).value.response, "maybe");
  assert.match(readAnswer(event({ rsvp: { allowMaybe: false } }), { ...ada, response: "maybe" }).problem, /yes or a no/);
  const e = event({ questions: [{ id: "q", label: "Shirt", type: "text", required: true }] });
  assert.equal(readAnswer(e, { ...ada, response: "no", plusOnes: [{}] }).value.partySize, 1);
  assert.match(readAnswer(e, ada).problem, /Shirt is required/);
});

test("a conditional question counts only while it shows", () => {
  const e = event({ questions: [
    { id: "email", label: "Email", type: "text" },
    { id: "a", label: "Team?", type: "select", options: ["Red", "Blue"], required: true },
    { id: "b", label: "Which seat?", type: "text", requiredWhenShown: true, showWhen: { fieldId: "a", equals: "Red" } },
  ] });
  assert.deepEqual(questionsToAsk(e, { a: "Blue" }).map((q) => q.id), ["a"]);
  assert.match(readAnswer(e, { ...ada, answers: { a: "Red" } }).problem, /Which seat/);
  assert.deepEqual(readAnswer(e, { ...ada, answers: { a: "Blue", b: "hidden", z: 1 } }).value.answers, { a: "Blue" });
  assert.match(readAnswer(e, { ...ada, answers: { a: "Green" } }).problem, /options/);
});

test("answers sent under their wording find their questions again", () => {
  const e = event({ questions: [{ id: "q1", label: "Shirt" }, { id: "q2", label: "Allergies", required: true }, { id: "q3", label: "Step-free access? (accessibility)", type: "checkbox" }] });
  const by = answersByQuestion(e, { answers: { Shirt: "M", "dietary:d1": ["Vegan"], Other: "x" }, dietary: "Nuts", accessibility: "true" });
  assert.deepEqual(by, { "dietary:d1": ["Vegan"], q1: "M", q2: "Nuts", q3: true });
  assert.match(readAnswer(e, { ...ada, answers: answersByQuestion(e, { answers: { Shirt: "M" } }) }).problem, /Allergies/);
});

test("a guest's link opens one registration and can't be forged", () => {
  const key = pageSecret({ EVENT_ACCESS_SECRET: "k" });
  const id = "11111111-1111-4111-8111-111111111111";
  const token = rsvpToken(id, key);
  assert.equal(readRsvpToken(token, key), id);
  assert.equal(readSignedId("invite", token, key), null);
  assert.equal(readRsvpToken(token.replace(/^1/, "2"), key), null);
  assert.equal(readRsvpToken(token, pageSecret({ EVENT_ACCESS_SECRET: "other" })), null);
  for (const junk of ["", null, id, `${id}.`, `${token}.x`]) assert.equal(readRsvpToken(junk, key), null);
});

test("database refusals become sentences", () => {
  assert.equal(rsvpError("EVENT_FULL").code, "full");
  assert.match(rsvpError("NOT_ENOUGH_ROOM", "2").error, /room for 2/);
  assert.equal(rsvpError("connection reset"), null);
});

test("a hybrid event asks which side a guest joins", () => {
  const hybrid = event({ type: "Hybrid", attendance: { inPerson: 0, online: null } });
  assert.match(readAnswer(hybrid, ada).problem, /in person or online/);
  assert.equal(readAnswer(hybrid, { ...ada, attending: "online" }).value.attending, "online");
  assert.equal(readAnswer(hybrid, ada, { atDoor: true, keepEmail: true }).value.attending, "in-person");
  // A guest changing something else keeps the side they chose.
  assert.equal(readAnswer(hybrid, ada, { keepEmail: true }).value.attending, null);
  assert.equal(readAnswer(hybrid, { ...ada, response: "no" }).value.attending, null);
  assert.deepEqual([attendanceLeft(hybrid, "in-person"), attendanceLeft(hybrid, "online")], [0, Infinity]);
  assert.equal(asksAttendance(event({ type: "Hybrid", tickets: [{}] })), false);
  assert.equal(readAnswer(event({ type: "Online" }), ada).value.attending, null);
  assert.equal(rsvpError("MODE_FULL", "online").status, 409);
});
