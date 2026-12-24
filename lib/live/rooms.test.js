import assert from "node:assert/strict";
import test from "node:test";

import { itemState, needOf, premiere, roomPlayer, runtimeSeconds } from "./rooms.js";

const at = (iso) => Date.parse(iso);

test("meeting links become a join button and films play in the page", () => {
  assert.deepEqual(roomPlayer("https://us02web.zoom.us/j/123?pwd=x"), { type: "link", src: "https://us02web.zoom.us/j/123?pwd=x", label: "Join on Zoom" });
  assert.equal(roomPlayer("https://meet.google.com/abc-defg-hij").label, "Join on Google Meet");
  assert.equal(roomPlayer("https://teams.microsoft.com/l/meetup-join/x").label, "Join on Microsoft Teams");
  assert.equal(roomPlayer("https://evil-zoom.us.example.com/j/1").label, "Open on evil-zoom.us.example.com");
  assert.equal(roomPlayer("https://cdn.example.com/a.mp4").type, "video");
  assert.equal(roomPlayer("https://youtu.be/abc", { startAt: 90, captions: true }).src, "https://www.youtube-nocookie.com/embed/abc?start=90&cc_load_policy=1&autoplay=1");
  assert.equal(roomPlayer("javascript:alert(1)").type, "none");
  assert.equal(roomPlayer("").type, "none");
});

test("a film plays as if live from its start, then on demand", () => {
  const film = { starts_at: "2027-03-01T10:00:00Z", config: { mode: "Simulive", duration: "30:00" } };
  assert.deepEqual(premiere(film, at("2027-03-01T09:59:00Z")), { state: "Scheduled", open: false, startAt: 0, secondsUntilStart: 60 });
  assert.deepEqual(premiere(film, at("2027-03-01T10:10:00Z")), { state: "Live", open: true, startAt: 600 });
  assert.equal(premiere(film, at("2027-03-01T10:31:00Z")).state, "On demand");
  assert.equal(premiere({ config: { mode: "On-demand" }, starts_at: "2099-01-01T00:00:00Z" }).open, true);
  assert.deepEqual([runtimeSeconds("42:15"), runtimeSeconds("1:02:03"), runtimeSeconds("45 min"), runtimeSeconds("long")], [2535, 3723, 2700, 0]);
});

test("drafts and on-site rooms stay hidden, a finished webinar shows its replay", () => {
  assert.equal(itemState({ module: "webinar", status: "Draft", config: {} }), null);
  assert.equal(itemState({ module: "room", status: "Live", config: { kind: "On-site" } }), null);
  assert.equal(itemState({ module: "room", status: "Offline", config: {} }), null);
  const done = { module: "webinar", status: "Scheduled", starts_at: "2027-03-01T10:00:00Z", ends_at: "2027-03-01T11:00:00Z", config: { joinUrl: "https://zoom.us/j/1" } };
  assert.equal(itemState(done, at("2027-03-01T12:00:00Z")), null);
  assert.equal(itemState({ ...done, config: { replayUrl: "https://youtu.be/x" } }, at("2027-03-01T12:00:00Z")).state, "Replay");
  // Marked Ended by hand, without an end time.
  assert.equal(itemState({ ...done, status: "Ended", ends_at: null, config: { replayUrl: "https://youtu.be/x" } }, at("2027-03-01T10:20:00Z")).state, "Replay");
  assert.equal(itemState({ ...done, status: "Ended", ends_at: null }, at("2027-03-01T10:20:00Z")), null);
  assert.equal(itemState(done, at("2027-03-01T09:50:00Z")).open, true);
  assert.equal(itemState(done, at("2027-03-01T09:00:00Z")).open, false);
});

test("who may open what", () => {
  const out = { signedIn: false, guest: false, member: false, registered: false };
  const guest = { signedIn: true, guest: true, member: false, registered: false };
  const room = { id: "r1", module: "room", config: { access: { free: true } } };
  assert.equal(needOf(room, out), "sign_in");
  assert.equal(needOf(room, { ...out, signedIn: true }), "ticket");
  assert.equal(needOf(room, guest), "");
  assert.equal(needOf({ ...room, config: { access: { free: true, everyone: true } } }, out), "");
  assert.equal(needOf({ ...room, config: { access: { free: false, membership: { enabled: true, planIds: ["p"] } } } }, guest), "members");
  assert.equal(needOf({ ...room, config: { access: { free: false, membership: { enabled: true, planIds: ["p"] } } } }, { ...guest, member: true }), "");
  const webinar = { id: "w", module: "webinar", config: { access: { free: true } } };
  assert.equal(needOf(webinar, guest), "register");
  assert.equal(needOf(webinar, { ...guest, registered: true }), "");
  assert.equal(needOf({ ...webinar, config: { requiresRegistration: false } }, guest), "");
  const table = { id: "b1", module: "breakout", config: {} };
  assert.equal(needOf(table, { ...guest, room: "b2" }), "other_room");
  assert.equal(needOf(table, { ...guest, room: "b1" }), "");
  assert.equal(needOf(table, { ...guest, room: undefined }), "");
  assert.equal(needOf(table, { staff: true }), "");
});
