import assert from "node:assert/strict";
import { test } from "node:test";

import { csvText } from "./csv.js";
import { arrivalCurve, change, moneyChange, moneyList, percent, timeline, timelineBy } from "./figures.js";
import { forecastEvent, forecastLine } from "./forecast.js";
import { addScores, npsOf, surveyScore } from "./scores.js";

test("money in two currencies is written side by side and never compared as one", () => {
  const now = [{ currency: "gbp", net: 1200.5 }, { currency: "eur", net: 45 }];
  assert.equal(moneyList(now, "net"), "£1,200.50 + €45");
  assert.deepEqual(moneyChange(now, [{ currency: "gbp", net: 100 }], "net"), {});
  assert.deepEqual(moneyChange([now[0]], [{ currency: "eur", net: 100 }], "net"), {});
  assert.deepEqual(moneyChange([{ currency: "eur", net: 150 }], [{ currency: "eur", net: 100 }], "net"), { delta: "+50%", trend: "up" });
});

test("nothing to divide by or compare with says nothing", () => {
  assert.equal(percent(3, 0), "");
  assert.equal(percent(1, 3, 1), "33.3%");
  assert.deepEqual(change(5, 0), {});
});

test("a timeline has no gaps, and long ones are grouped", () => {
  const short = timeline([{ day: "2026-02-27", n: 1 }, { day: "2026-03-02", n: 2 }], ["n"], { from: "2026-02-26", to: "2026-03-02" });
  assert.deepEqual(short.values.n, [0, 1, 0, 0, 2]);
  const weeks = timeline([{ day: "2026-01-01", n: 1 }, { day: "2026-01-04", n: 1 }, { day: "2026-01-05", n: 5 }, { day: "2026-06-01", n: 2 }], ["n"]);
  assert.equal(weeks.step, "week");
  assert.deepEqual(weeks.values.n.slice(0, 2), [2, 5]);
  assert.equal(weeks.values.n.reduce((a, b) => a + b, 0), 9);
  assert.deepEqual(timeline([], ["n"]).labels, []);
});

test("small lines are added up as Other", () => {
  const rows = ["a", "b", "c", "d"].map((name, i) => ({ day: "2026-01-01", name, n: 10 - i }));
  const t = timelineBy(rows, "name", "n", { max: 3 });
  assert.deepEqual(t.names, ["a", "b", "Other"]);
  assert.deepEqual(t.values.Other, [15]);
});

test("the arrival curve fills quiet quarters and adds up", () => {
  assert.deepEqual(arrivalCurve([{ minute: 1080, people: 2 }, { minute: 1110, people: 4 }]), { labels: ["18:00", "18:15", "18:30"], arrivals: [2, 0, 4], total: [2, 2, 6] });
});

const days = (from, to, tickets) => Array.from({ length: to - from + 1 }, (_, i) => ({ day: new Date(Date.parse("2026-12-24T00:00:00Z") + (from + i) * 86_400_000).toISOString().slice(0, 10), currency: "gbp", tickets, orders: tickets, net: tickets * 10 }));
const event = (over) => ({ id: "e", name: "Gala", date: "2027-01-03", today: "2026-12-24", capacity: 0, days: [], ...over });

test("no forecast until there is enough to go on", () => {
  assert.equal(forecastEvent(event()).ready, false);
  assert.match(forecastEvent(event({ days: days(-5, -1, 9) })).why, /14 days of sales/);
  assert.match(forecastEvent(event({ days: days(-20, -20, 3) })).why, /at least 10 orders/);
});

test("the last 14 full days are carried on, per currency, and stop at capacity", () => {
  const steady = forecastEvent(event({ days: days(-14, -1, 2) }));
  assert.deepEqual([steady.sold, steady.pace, steady.expected, steady.low, steady.high], [28, 2, 48, 48, 48]);
  assert.deepEqual(steady.money, [{ currency: "gbp", now: 280, expected: 480 }]);
  const rising = forecastEvent(event({ days: [...days(-14, -8, 1), ...days(-7, -1, 3), ...days(0, 0, 50)] }));
  assert.deepEqual([rising.sold, rising.pace, rising.expected, rising.low, rising.high], [78, 2, 98, 88, 108]);
  const full = forecastEvent(event({ capacity: 38, days: days(-14, -1, 2) }));
  assert.deepEqual([full.expected, full.high, full.fullOn, Math.round(full.money[0].expected)], [38, 38, "2026-12-29", 380]);
  const line = forecastLine(event({ days: days(-14, -1, 2) }), steady);
  assert.equal(line.expected.at(-1), 48);
  assert.equal(line.sold.at(-1), null);
});

test("survey scores add up from answers, not from averages", () => {
  const record = (form) => ({ module: "survey", name: "s", config: { questions: form.map((q) => q.text), form } });
  const a = surveyScore(record([{ id: "n", text: "Recommend?", type: "nps" }, { id: "r", text: "Food", type: "rating" }]), [{ question: "n", answer: "10", people: "3" }, { question: "n", answer: "6", people: "1" }, { question: "r", answer: "5", people: "2" }], 4);
  const b = surveyScore(record([{ id: "n", text: "Recommend?", type: "nps" }]), [{ question: "n", answer: "7", people: 1 }], 1);
  assert.equal(npsOf(a.nps), 50);
  assert.equal(a.average, 5);
  const all = addScores([a, b]);
  assert.deepEqual([npsOf(all.nps), all.nps.answers, all.responses], [40, 5, 5]);
  assert.equal(npsOf(addScores([]).nps), null);
});

test("a guest's text can't run as a formula in the file", () => {
  assert.equal(csvText([{ Name: "=cmd()", Note: 'a "b", c', Net: -12.5 }]), "Name,Note,Net\r\n'=cmd(),\"a \"\"b\"\", c\",-12.5");
});
