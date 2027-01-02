import assert from "node:assert/strict";
import test from "node:test";

import { agendaView, overlapsMine, sessionInstants, speakerCard } from "./view.js";

const event = { id: "e", event_date: "2027-03-01", timezone: "America/New_York" };
const row = (id, config, status = "Scheduled") => ({ id, name: id, status, config: { startTime: "10:00", endTime: "11:00", ...config } });
const ada = { id: "sp1", name: "Ada", status: "Confirmed", cover_url: "https://x/a.png", config: { title: "CTO", company: "AE", email: "ada@private.test", phone: "123", bio: "Hi", twitter: "@ada", website: "javascript:alert(1)", avNeeds: "lapel mic" } };

test("drafts, cancelled and deleted sessions stay with the team", () => {
  const view = agendaView({ event, sessions: [row("a", {}), row("b", {}, "Draft"), row("c", {}, "Cancelled"), { ...row("d", {}), deleted_at: "2027-01-01" }], speakers: [] });
  assert.deepEqual(view.map((s) => s.id), ["a"]);
});

test("a speaker's card never carries contact details, files or unsafe links", () => {
  const card = speakerCard(ada);
  assert.deepEqual(Object.keys(card).sort(), ["bio", "company", "id", "links", "name", "photo", "title"]);
  assert.doesNotMatch(JSON.stringify(agendaView({ event, sessions: [row("a", { speakerIds: ["sp1"], producerNotes: "secret" })], speakers: [ada] })), /private\.test|123|lapel|secret/);
  assert.deepEqual(card.links, [{ label: "X", href: "https://x.com/ada" }]);
});

test("a speaker who declined isn't listed", () => {
  const [s] = agendaView({ event, sessions: [row("a", { speakerIds: ["sp1"], speaker: "Ada" })], speakers: [{ ...ada, status: "Declined" }] });
  assert.deepEqual([s.speakers, s.speakerText], [[], ""]);
});

test("times are the event's own, and the event's date fills in only when there is one day", () => {
  assert.equal(sessionInstants({ date: "2027-03-02", startTime: "10:00", endTime: "11:30" }, event.timezone).endsAt, "2027-03-02T16:30:00.000Z");
  const one = agendaView({ event, sessions: [row("a", { day: "Day 1" })], speakers: [] });
  assert.equal(one[0].startsAt, "2027-03-01T15:00:00.000Z");
  const two = agendaView({ event, sessions: [row("a", { day: "Day 1" }), row("b", { day: "Day 2" })], speakers: [] });
  assert.equal(two[0].startsAt, null);
});

test("places left follow the limit, and can be hidden while full still shows", () => {
  const sessions = [row("a", { signup: "places", capacity: 2 }), row("b", { startTime: "12:00", endTime: "13:00" })];
  const figures = new Map([["a", { going: 2 }]]);
  assert.deepEqual(agendaView({ event, sessions, speakers: [], figures }).map((s) => [s.limited, s.left, s.full]), [[true, 0, true], [false, null, false]]);
  assert.deepEqual(agendaView({ event, sessions, speakers: [], figures, showPlaces: false }).map((s) => [s.left, s.full])[0], [null, true]);
});

test("a guest is told what overlaps on their own list", () => {
  const view = agendaView({ event, sessions: [row("a", {}), row("b", { startTime: "10:30", endTime: "11:30" }), row("c", { startTime: "11:00", endTime: "12:00" })], speakers: [], mine: new Map([["a", "going"], ["c", "waiting"]]) });
  assert.deepEqual(overlapsMine(view.find((s) => s.id === "b"), view).map((s) => s.id), ["a"]);
});
