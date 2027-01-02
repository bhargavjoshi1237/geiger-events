import assert from "node:assert/strict";
import { test } from "node:test";

import { answersByOrder, answersLine, answerTable, answerText, attendeeAnswers, formAnswers, guestAnswers, orderAnswers, registrationOf } from "./answers.js";

const row = (seatIndex, question, value, more = {}) => ({ seatIndex, question, value, ticketRef: "t1", clientRef: null, registrationId: null, ...more });
const reg = (more) => ({ id: "r1", eventId: "e1", name: "Ada", email: "Ada@Example.com", status: "Confirmed", createdAt: "2027-01-01T10:00:30Z", answers: {}, ...more });
const order = (more) => ({ id: "o1", eventId: "e1", name: "Ada", email: "ada@example.com", createdAt: "2027-01-01T10:00:00Z", ...more });

test("an answer reads as text, whatever it was asked with", () => {
  assert.equal(answerText(true), "Yes");
  assert.equal(answerText(["Vegan", "Nuts"]), "Vegan, Nuts");
  assert.equal(answerText(0), "0");
  for (const blank of [null, undefined, "", false, []]) assert.equal(answerText(blank), "");
});

test("dietary questions get their name back, and unnamed ones still show", () => {
  const r = reg({ dietary: "Vegan", answers: { Company: "Acme", "dietary:q1": ["Halal"], "dietary:gone": "Yes please", Empty: "" } });
  assert.deepEqual(formAnswers(r, [{ id: "q1", label: "Your diet" }]), [
    { question: "Dietary needs", text: "Vegan" },
    { question: "Company", text: "Acme" },
    { question: "Your diet", text: "Halal" },
    { question: "Dietary or accessibility question", text: "Yes please" },
  ]);
});

test("ticket answers are grouped by attendee in order of place", () => {
  const people = attendeeAnswers([row(1, "Meal", "Fish"), row(0, "Meal", "Veg"), row(0, "Shirt", "M"), row(2, "Meal", "")]);
  assert.deepEqual(people.map((p) => [p.seat, p.answers.map((a) => a.text)]), [[0, ["Veg", "M"]], [1, ["Fish"]]]);
});

test("an order's answers are found by its checkout reference", () => {
  const rows = [row(0, "Meal", "Veg", { clientRef: "c1" }), row(0, "Meal", "Abandoned", { clientRef: "c2" })];
  const mine = { stripePaymentDetails: { checkoutSession: { metadata: { clientRef: "c1" } } } };
  assert.equal(orderAnswers(order(mine), { rows }).attendees[0].answers[0].text, "Veg");
  assert.equal(orderAnswers(order({ clientRef: "c1" }), { rows }).attendees[0].answers[0].text, "Veg");
  assert.deepEqual(orderAnswers(order({ clientRef: "c9" }), { rows }).attendees, []);
});

test("without a reference the registration filed with the order is used", () => {
  const registrations = [reg({ id: "old", createdAt: "2026-12-01T10:00:00Z" }), reg(), reg({ id: "other", eventId: "e2" })];
  assert.equal(registrationOf(order(), registrations).id, "r1");
  assert.equal(registrationOf(order({ createdAt: "2026-12-20T10:00:00Z" }), registrations), null);
  const rows = [row(0, "Meal", "Veg", { registrationId: "r1" }), row(0, "Meal", "Before", { registrationId: "old" })];
  const found = orderAnswers(order(), { rows, registrations });
  assert.equal(found.registration.id, "r1");
  assert.deepEqual(found.attendees.map((a) => a.answers[0].text), ["Veg"]);
});

test("each order of a group shows its own person's answers", () => {
  const rows = [row(0, "Meal", "Veg", { clientRef: "c1", registrationId: "r1" }), row(1, "Meal", "Fish", { clientRef: "c1", registrationId: "r1" })];
  const second = order({ email: "bo@example.com", clientRef: "c1", group: { id: "g1", index: 1, organizer: "ada@example.com" } });
  const found = orderAnswers(second, { rows, registrations: [reg()] });
  assert.equal(found.registration.id, "r1");
  assert.deepEqual(found.attendees.map((a) => a.answers[0].text), ["Fish"]);
});

test("the event's list leaves out unpaid checkouts and keeps buyers who were approved first", () => {
  const registrations = [reg({ answers: { Company: "Acme" } }), reg({ id: "r2", name: "Cy", email: "cy@example.com" }), reg({ id: "r3", name: "No answers", email: "no@example.com" })];
  const rows = [
    row(0, "Meal", "Veg", { registrationId: "r1", clientRef: "c1" }),
    row(0, "Meal", "Abandoned", { clientRef: "c2" }),
    row(0, "Meal", "Fish", { clientRef: "c3" }),
    row(0, "Meal", "Soup", { clientRef: "c4" }),
  ];
  const orders = [order({ clientRef: "c1" }), order({ id: "o3", email: "CY@example.com", clientRef: "c3" }), order({ id: "o4", name: "Di", email: "di@example.com", clientRef: "c4" })];
  const people = guestAnswers({ registrations, rows, orders });
  assert.deepEqual(people.map((p) => [p.name, p.attendees[0]?.answers[0].text]).sort(), [["Ada", "Veg"], ["Cy", "Fish"], ["Di", "Soup"]]);
});

test("an export finds every order's answers", () => {
  const registrations = [reg({ answers: { Company: "Acme" } }), reg({ id: "r2", email: "cy@example.com" })];
  const rows = [row(0, "Meal", "Veg", { registrationId: "r1" }), row(0, "Meal", "Fish", { clientRef: "c3" }), row(0, "Meal", "Abandoned", { clientRef: "c2" })];
  const found = answersByOrder([order(), order({ id: "o2", email: "cy@example.com", clientRef: "c3" }), order({ id: "o3", email: "" })], { rows, registrations });
  assert.deepEqual([...found], [["o1", "Company: Acme; Meal: Veg"], ["o2", "Meal: Fish"], ["o3", ""]]);
});

test("the sheet has a row per attendee, and booking-wide answers only once", () => {
  const [person] = guestAnswers({
    registrations: [reg({ answers: { Company: "Acme" } })],
    rows: [row(0, "Meal", "Veg", { registrationId: "r1" }), row(1, "Meal", "Fish", { registrationId: "r1" })],
  });
  const { questions, rows } = answerTable([person]);
  assert.deepEqual(questions, ["Company", "Meal"]);
  assert.deepEqual(rows.map((r) => [r.attendee, r.cells]), [[1, { Company: "Acme", Meal: "Veg" }], [2, { Meal: "Fish" }]]);
  assert.equal(answersLine(person), "Company: Acme; Attendee 1 (Meal: Veg); Attendee 2 (Meal: Fish)");
  assert.equal(answersLine({ form: [], attendees: [person.attendees[0]] }), "Meal: Veg");
});
