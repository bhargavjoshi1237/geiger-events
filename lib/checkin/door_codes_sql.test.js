import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openDoor } from "./door_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
let event;
const codes = {};
before(async () => {
  if (!harnessPath) return;
  h = await openDoor();
  await h.settings({ kiosk: { enabled: true }, offline: { enabled: true } });
  event = await h.event({ metadata: { checkin: { liveCodes: true }, checkinDoorKiosk: { kiosk: true } } });
  await h.guest(event, { name: "Ana Lima", email: "ana@example.test" });
  Object.assign(codes, { staff: await h.role("staff"), sells: await h.role("staff", { canScan: false, canSell: true }), kiosk: await h.role("kiosk"), issue: await h.role("issue") });
});
after(async () => { await h?.db.close(); });

const search = (code) => h.as(null, "select name, email from events.checkin_search(p_event => $1, p_code => $2, p_query => 'ana lima')", [event, code]);
const snapshot = (code) => h.call(null, "checkin_snapshot", { p_event: event, p_code: code });

test("door staff see addresses, and a kiosk in public never does", sql, async () => {
  assert.deepEqual(await search(codes.staff), [{ name: "Ana Lima", email: "ana@example.test" }]);
  assert.deepEqual(await search(codes.kiosk), [{ name: "Ana Lima", email: "" }]);
  const list = async (code) => JSON.stringify(await snapshot(code));
  assert.match(await list(codes.staff), /ana@example\.test/);
  const kiosk = await list(codes.kiosk);
  assert.match(kiosk, /Ana Lima/);
  assert.doesNotMatch(kiosk, /ana@example\.test/);
});

test("an issue desk's code doesn't open the door's guest list", sql, async () => {
  assert.match((await search(codes.issue)).error, /INVALID_CODE/);
  assert.match((await snapshot(codes.issue)).error, /INVALID_CODE/);
});

test("only a device that lets people in can read refreshing codes", sql, async () => {
  const key = async (code) => (await h.one("select events.door_setup($1, events.checkin_validate_code($1, $2)) ->> 'liveKey' as k", [event, code])).k;
  assert.ok(await key(codes.staff));
  assert.ok(await key(codes.kiosk));
  assert.equal(await key(codes.sells), null);
});
