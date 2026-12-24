import assert from "node:assert/strict";
import test from "node:test";

import { webinarCalendar } from "../agenda/calendar.js";
import { calendarPath, calendarSigned, webinarContent, webinarEnd, webinarSkip } from "./webinar_content.js";

const key = "test-key";
const event = { id: "11111111-1111-4111-8111-111111111111", name: "DevSummit", timezone: "Europe/London", status: "Published" };
const room = {
  id: "22222222-2222-4222-8222-222222222222", module: "webinar", name: "Fast pages", status: "Scheduled",
  starts_at: "2027-03-01T10:00:00Z", ends_at: "2027-03-01T11:00:00Z", config: { access: { free: true }, joinUrl: "https://zoom.us/j/1", presenter: "Ada" },
};
const before = Date.parse("2027-03-01T09:00:00Z");
const after = Date.parse("2027-03-01T12:00:00Z");
const withReplay = { ...room, status: "Ended", config: { ...room.config, replayUrl: "https://youtu.be/x" } };
const say = (step, r, now) => webinarContent(step, { room: r, event, baseUrl: "https://app.test/events", now, key });
const words = (mail) => mail.blocks.map((b) => b.text || b.url).join("\n");

test("a calendar link opens only the webinar it was made for", () => {
  const token = new URL(calendarPath(event.id, room.id, key), "https://app.test").searchParams.get("t");
  assert.equal(calendarSigned(room.id, token, key), true);
  assert.equal(calendarSigned(event.id, token, key), false);
  assert.equal(calendarSigned(room.id, token, "other-key"), false);
  assert.equal(calendarSigned(room.id, "", key), false);
  assert.equal(calendarSigned(room.id, null, key), false);
});

test("a webinar without an end time lasts its length, else an hour", () => {
  assert.equal(webinarEnd(room), "2027-03-01T11:00:00.000Z");
  assert.equal(webinarEnd({ ...room, ends_at: null, config: { duration: "45 min" } }), "2027-03-01T10:45:00.000Z");
  assert.equal(webinarEnd({ ...room, ends_at: null, config: {} }), "2027-03-01T11:00:00.000Z");
  assert.equal(webinarEnd({ ...room, ends_at: "2027-03-01T09:00:00Z", config: {} }), "2027-03-01T11:00:00.000Z");
});

test("the confirmation has the time and the calendar file, and neither without a date", () => {
  const mail = say("registered", room, before);
  assert.match(mail.subject, /Fast pages/);
  assert.match(words(mail), /calendar\.ics/);
  assert.match(words(mail), /London/);
  const undated = words(say("registered", { ...room, starts_at: null }, before));
  assert.doesNotMatch(undated, /calendar\.ics/);
  assert.doesNotMatch(undated, /When:/);
});

test("a title can't put tags or links into the message", () => {
  const mail = say("registered", { ...room, name: "{{email}} [x](y)" }, before);
  assert.doesNotMatch(mail.subject, /[{}[\]]/);
});

test("a reminder is only written before the start, and a replay only once there is one", () => {
  assert.ok(say("reminder", room, before));
  assert.equal(say("reminder", room, after), null);
  assert.equal(say("replay", room, after), null);
  assert.match(words(say("replay", withReplay, after)), new RegExp(`watch\\?room=${room.id}`));
  assert.equal(say("other", room, before), null);
});

test("nobody gets a message they shouldn't", () => {
  const person = { holds: true };
  const why = (step, change = {}, now = before) => webinarSkip(step, { room, event, person, now, ...change });
  assert.equal(why("registered"), "");
  assert.equal(why("reminder"), "");
  assert.equal(why("reminder", {}, after), "too_late");
  assert.equal(why("registered", { person: null }), "removed");
  assert.equal(why("registered", { room: null }), "cancelled");
  assert.equal(why("registered", { room: { ...room, status: "Cancelled" } }), "cancelled");
  assert.equal(why("registered", { room: { ...room, status: "Ended" } }), "cancelled");
  assert.equal(why("registered", { event: { ...event, status: "Cancelled" } }), "event_cancelled");
  assert.equal(why("registered", { event: { ...event, deleted_at: "2027-01-01" } }), "event_cancelled");
  assert.equal(why("registered", { person: { holds: false } }), "no_ticket");
  assert.equal(why("replay", { room: withReplay }, after), "");
  assert.equal(why("replay", { room: withReplay, person: { holds: false } }, after), "no_ticket");
  assert.equal(why("replay", {}, after), "cancelled");
});

test("the calendar file holds one entry with a fixed id", () => {
  const file = webinarCalendar({ id: room.id, name: "Fast; pages, 2027", startsAt: room.starts_at, endsAt: room.ends_at, eventName: "DevSummit", url: "https://app.test/events/e/x/watch" });
  assert.match(file, new RegExp(`UID:webinar-${room.id}@geiger-events`));
  assert.match(file, /DTSTART:20270301T100000Z\r\n/);
  assert.match(file, /DTEND:20270301T110000Z\r\n/);
  assert.match(file, /SUMMARY:Fast\\; pages\\, 2027\r\n/);
  assert.equal(file.split("BEGIN:VEVENT").length, 2);
  for (const line of file.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
});
