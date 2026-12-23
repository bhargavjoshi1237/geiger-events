import { test } from "node:test";
import assert from "node:assert/strict";

import { linesFromSeats, linesName } from "../../../../../../lib/orders/lines.js";
import { buildTicketAnswers, countedName, placesByTicket, questionForms, refusedSeats, seatKey } from "./order_payload.js";

const ADULT = { id: 1, name: "Adult", price: 50, ticketTypeId: "type-a" };
const CHILD = { id: 2, name: "Child", price: 30, ticketTypeId: "type-c" };
const TICKETS = [ADULT, CHILD];
const SEATS = ["f12", "f13", "f14"];
const LINES = linesFromSeats(SEATS, { f12: "1", f13: "2", f14: "1" }, TICKETS);

const QUESTIONS = {
  "type-a": [{ id: "meal", label: "Meal", required: true }],
  "type-c": [{ id: "age", label: "Age", required: true }, { id: "meal", label: "Meal" }],
};

test("an ordinary order is one ticket covering every place", () => {
  assert.deepEqual(placesByTicket({ qty: 2, ticket: ADULT }), [{ ticket: ADULT, places: [0, 1] }]);
  assert.deepEqual(placesByTicket({ qty: 2, ticket: null }), []);
});

test("each seat's questions are its own ticket's, in the order of the seats", () => {
  const byTicket = placesByTicket({ qty: 3, ticket: ADULT, lines: LINES, seatIds: SEATS, tickets: TICKETS });
  assert.deepEqual(byTicket.map((p) => p.places), [[0, 2], [1]]);
  const forms = questionForms(byTicket, QUESTIONS);
  assert.deepEqual(forms.map((f) => [f.place, f.ticket.name, f.questions.length]), [[0, "Adult", 1], [1, "Child", 2], [2, "Adult", 1]]);
  assert.deepEqual(questionForms(byTicket, { "type-c": QUESTIONS["type-c"] }).map((f) => f.place), [1]);
  assert.deepEqual(questionForms(byTicket, {}), []);
});

test("answers are saved a ticket at a time, and no two places share an index", () => {
  const forms = questionForms(placesByTicket({ qty: 3, lines: LINES, seatIds: SEATS, tickets: TICKETS }), QUESTIONS);
  const answers = { [seatKey(0, "meal")]: "Fish", [seatKey(1, "age")]: "7", [seatKey(1, "meal")]: "", [seatKey(2, "meal")]: "Veg", [seatKey(2, "age")]: "left over" };
  const saved = buildTicketAnswers(forms, answers);
  assert.deepEqual(saved.map((s) => s.ticket.ticketTypeId), ["type-a", "type-c"]);
  assert.deepEqual(saved[0].answers, [{ questionId: "meal", seatIndex: 0, value: "Fish" }, { questionId: "meal", seatIndex: 2, value: "Veg" }]);
  assert.deepEqual(saved[1].answers, [{ questionId: "age", seatIndex: 1, value: "7" }]);
  assert.deepEqual(buildTicketAnswers(forms, {}), []);
});

test("a mixed order's name isn't counted twice", () => {
  assert.equal(countedName(3, linesName(LINES)), "2 × Adult, 1 × Child");
  assert.equal(countedName(2, "Adult"), "2 × Adult");
  assert.equal(countedName(1, "2 × 1 deal"), "1 × 2 × 1 deal");
});

test("only what the map can fix goes back to the map", () => {
  assert.equal(refusedSeats(409, "One of those seats isn't on sale. Please pick your seats again."), true);
  assert.equal(refusedSeats(503, "Couldn't check the prices of your seats. Please try again."), false);
  assert.equal(refusedSeats(409, "The price of this order has changed since you opened the page."), false);
  assert.equal(refusedSeats(409, "There aren't enough tickets left for this order."), false);
  assert.equal(refusedSeats(409, "There aren't enough tickets left for this order.", { countOnMap: true }), true);
});
