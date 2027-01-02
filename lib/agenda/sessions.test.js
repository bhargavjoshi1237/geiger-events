import assert from "node:assert/strict";
import test from "node:test";

import { agendaDays, clashesOf, dayLabelFor, findConflicts, placesLeft, sessionCapacity } from "./sessions.js";

const s = (id, config, status = "Scheduled") => ({ id, name: id, status, config: { eventId: "e1", date: "2027-03-01", day: "Mon 1 Mar", startTime: "10:00", endTime: "11:00", ...config } });
const kinds = (list, speakers) => findConflicts(list, speakers).pairs.map((p) => `${p.kind}:${p.value}:${p.a.id}-${p.b.id}`);

test("two sessions in one room at the same time clash, back to back ones don't", () => {
  assert.deepEqual(kinds([s("a", { room: "Hall 1" }), s("b", { room: "hall 1 ", startTime: "10:30", endTime: "11:30" }), s("c", { room: "Hall 1", startTime: "11:30", endTime: "12:00" })]), ["room:Hall 1:a-b"]);
});

test("a speaker can't be in two rooms, whether picked from the list or typed", () => {
  const ada = { id: "sp1", name: "Ada Lovelace" };
  assert.deepEqual(kinds([s("a", { speakerIds: ["sp1", "sp2"] }), s("b", { speakerIds: ["sp1"] })], [ada]), ["speaker:Ada Lovelace:a-b"]);
  assert.deepEqual(kinds([s("a", { speakerIds: ["sp1"] }), s("b", { speaker: "Bob, ada lovelace" })], [ada]), ["speaker:Ada Lovelace:a-b"]);
  assert.deepEqual(kinds([s("a", { speaker: "Ada & Bob" }), s("b", { speaker: "bob" })]), ["speaker:Bob:a-b"]);
});

test("different days, cancelled sessions and sessions without a time don't clash", () => {
  assert.deepEqual(kinds([s("a", { room: "X" }), s("b", { room: "X", date: "2027-03-02", day: "Tue 2 Mar" }), s("c", { room: "X" }, "Cancelled"), s("d", { room: "X", startTime: "", endTime: "" })]), []);
});

test("agendas from before sessions had dates still compare by the day's name", () => {
  const old = (id, day) => s(id, { date: "", day, room: "X" });
  assert.deepEqual(kinds([old("a", "Day 1"), old("b", "Day 1"), old("c", "Day 2")]), ["room:X:a-b"]);
});

test("the same room name at another event is another room, the same speaker is the same person", () => {
  assert.deepEqual(kinds([s("a", { room: "Main", speakerIds: ["sp1"] }), s("b", { room: "Main", speakerIds: ["sp1"], eventId: "e2" })], [{ id: "sp1", name: "Ada" }]), ["speaker:Ada:a-b"]);
});

test("the form warns only about its own session", () => {
  const others = [s("a", { room: "X" }), s("b", { room: "X" }), s("c", { room: "Y" })];
  assert.deepEqual(clashesOf(s("new", { room: "Y" }), others).map((c) => `${c.kind}:${c.with.id}`), ["room:c"]);
  assert.deepEqual(clashesOf(s("a", { room: "Z" }), others), []);
});

test("days are in date order, named days last", () => {
  const list = [s("a", { date: "2027-03-02", day: "Tue 2 Mar" }), s("b", {}), s("c", { date: "", day: "Day 10" }), s("d", { date: "", day: "Day 9" })];
  assert.deepEqual(agendaDays(list), ["Mon 1 Mar", "Tue 2 Mar", "Day 9", "Day 10"]);
  assert.equal(dayLabelFor("2027-03-01"), "Mon 1 Mar");
  assert.equal(dayLabelFor("soon"), "");
});

test("a limit counts only when places are limited", () => {
  assert.equal(sessionCapacity({ signup: "places", capacity: "30" }), 30);
  assert.equal(sessionCapacity({ signup: "open", capacity: 30 }), null);
  assert.equal(sessionCapacity({ signup: "places", capacity: -3 }), null);
  assert.equal(placesLeft({ signup: "places", capacity: 2 }, 5), 0);
  assert.equal(placesLeft({}, 5), null);
});
