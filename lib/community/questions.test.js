import assert from "node:assert/strict";
import test from "node:test";

import { checkAnswers, isOpen, questionProblems, questionsOf, summarise } from "./questions.js";

const survey = { module: "survey", config: { questions: ["How was it?", "Would you come back?", "Which talks?", "Anything else?"], form: [
  { id: "a", text: "How was it?", type: "rating", required: true }, { id: "b", text: "Would you come back?", type: "nps" }, { id: "c", text: "Which talks?", type: "multi", options: ["Ada", "Grace"] }] } };

test("a question the phone app added is a written one, and the typed ones keep their id", () => {
  assert.deepEqual(questionsOf(survey).map((q) => [q.id, q.type]), [["a", "rating"], ["b", "nps"], ["c", "multi"], ["Anything else?", "text"]]);
});

test("only answers that can be picked are kept", () => {
  const qs = questionsOf(survey);
  assert.deepEqual(checkAnswers(qs, { a: 4, b: "11", c: ["Ada", "Eve", "Ada"], x: "y", "Anything else?": "  ok " }).answers, { a: "4", c: ["Ada"], "Anything else?": "ok" });
  assert.match(checkAnswers(qs, { b: "3" }).error, /How was it/);
  assert.match(checkAnswers(questionsOf({ module: "poll", name: "?", config: { options: ["A", "B"] } }), { vote: "C" }).error, /Pick/);
});

test("problems name what is missing", () => {
  assert.equal(questionProblems({ module: "poll", config: { options: ["A", " A "] } }).length, 1);
  assert.equal(questionProblems({ module: "survey", config: { questions: ["Pick"], form: [{ text: "Pick", type: "choice", options: ["one"] }] } }).length, 1);
  assert.deepEqual(questionProblems(survey), []);
});

test("shares, averages and the recommend score come from the answers", () => {
  const [rating, nps, multi, text] = summarise(questionsOf(survey), [
    { question: "a", answer: "5", people: 3 }, { question: "a", answer: "1", people: 1 }, { question: "b", answer: "10", people: 2 }, { question: "b", answer: "3", people: 1 }, { question: "b", answer: "8", people: 1 },
    { question: "c", answer: "Ada", people: 2 }, { question: "c", answer: "Old", people: 1 }], 4);
  assert.equal(rating.average, 4);
  assert.equal(rating.bars.at(-1).share, 75);
  assert.equal(nps.nps, 25);
  assert.deepEqual(multi.bars.map((b) => [b.answer, b.share, b.removed]), [["Ada", 50, false], ["Grace", 0, false], ["Old", 25, true]]);
  assert.equal(text.bars, null);
});

test("it stops taking answers when closed or past its end", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  assert.equal(isOpen({ status: "Live" }, now), true);
  assert.equal(isOpen({ status: "Draft" }, now), false);
  assert.equal(isOpen({ status: "Open", endsAt: "2026-06-01T11:59:00Z" }, now), false);
});
