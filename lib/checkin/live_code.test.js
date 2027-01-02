import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { codeNow, withClock } from "../portal/live_codes.js";
import { harnessPath, openDoor } from "./door_harness.js";
import { STEP_MS, liveCodeProblem, liveCodes, stepAt } from "./live_code.js";
import { scanProblem } from "./live_code_server.js";
import { scanQuery } from "./scan.js";

const KEY = "ab".repeat(32);
const ID = "3f2b9c1e-0000-4000-8000-000000000001";
const OTHER = "3f2b9c1e-0000-4000-8000-000000000002";
const NOW = Date.parse("2026-12-30T19:00:10Z");
const codeAt = async (offset, id = ID, key = KEY) => (await liveCodes(key, id, stepAt(NOW) + offset, 1))[0];

test("a code opens the door for up to 90 seconds, and any scanner still reads the ticket in it", async () => {
  const code = await codeAt(0);
  assert.equal(scanQuery(code).id, ID);
  assert.ok(code.length <= 84, "small enough for an easy QR code");
  for (const offset of [-2, -1, 0, 1]) assert.equal(await liveCodeProblem(KEY, await codeAt(offset), ID, NOW), null);
  for (const offset of [-3, -500, 2, 90]) assert.equal(await liveCodeProblem(KEY, await codeAt(offset), ID, NOW), "expired");
  assert.equal(await liveCodeProblem(KEY, code.toUpperCase(), ID.toUpperCase(), NOW), null);
});

test("a copy, a forged code and a code for another ticket are refused", async () => {
  const code = await codeAt(0);
  assert.equal(await liveCodeProblem(KEY, ID, ID, NOW), "copy");
  assert.equal(await liveCodeProblem(KEY, "", ID, NOW), "copy");
  assert.equal(await liveCodeProblem("cd".repeat(32), code, ID, NOW), "fake");
  assert.equal(await liveCodeProblem(KEY, code.replace(/.$/, (c) => (c === "0" ? "1" : "0")), ID, NOW), "fake");
  // Someone's own good code, sent along with the id of the ticket they want to use.
  assert.equal(await liveCodeProblem(KEY, `${OTHER} ${code}`, OTHER, NOW), "fake");
  // A step moved forward no longer matches its signature.
  assert.equal(await liveCodeProblem(KEY, (await codeAt(-9)).replace(stepAt(NOW - 9 * STEP_MS).toString(36), stepAt(NOW).toString(36)), ID, NOW), "fake");
});

test("the phone shows the right code even when its clock is wrong", async () => {
  const first = stepAt(NOW);
  const data = { live: true, now: NOW, first, stepMs: STEP_MS, codes: await liveCodes(KEY, ID, first, 4) };
  const phone = NOW - 3_600_000;
  const pack = withClock(data, phone);
  assert.deepEqual(codeNow(pack, phone), { code: data.codes[0], left: 3, secondsLeft: 20 });
  assert.equal(codeNow(pack, phone + 20_000).code, data.codes[1]);
  assert.equal(await liveCodeProblem(KEY, codeNow(pack, phone + 95_000).code, ID, NOW + 95_000), null);
  assert.deepEqual([codeNow(pack, phone + 500_000).code, codeNow(pack, phone + 500_000).left], [null, 0]);
});

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
const LIVE = { metadata: { checkin: { liveCodes: true } } };
let h;
before(async () => {
  if (harnessPath) h = await openDoor();
});
after(async () => {
  await h?.db.close();
});
const server = () => ({ rpc: async (name, args) => { const data = await h.call("service", name, args); return data?.error ? { data: null, error: { message: data.error } } : { data, error: null }; } });

test("each event has its own key, which only the server and signed-in door devices get", sql, async () => {
  await h.settings({});
  const [plain, one, two] = [await h.event(), await h.event(LIVE), await h.event(LIVE)];
  const key = (id) => h.call("service", "live_code_key", { p_event: id });
  assert.equal(await key(plain), null);
  assert.match(await key(one), /^[0-9a-f]{64}$/);
  assert.equal(await key(one), await key(one));
  assert.notEqual(await key(one), await key(two));
  for (const who of [null, h.U.outsider, h.U.owner]) assert.match((await h.call(who, "live_code_key", { p_event: one })).error, /permission denied/);

  const list = async (id, code) => h.call(null, "checkin_snapshot", { p_event: id, p_code: code, p_device: null, p_route: "checkin", p_app_version: null, p_agent: null, p_queued: 0 });
  const code = await h.role("staff");
  assert.equal((await list(one, code)).event.rules.liveKey, await key(one));
  assert.equal((await list(plain, code)).event.rules.liveKey, null);
  assert.match((await list(one, "0000000000")).error, /INVALID_CODE/);
  const rules = await h.call("service", "door_rules", { p_event: one });
  assert.deepEqual([rules.live, "liveKey" in rules], [true, false]);
});

test("the server refuses a copied order code only while codes refresh, and leaves numbers and RSVPs alone", sql, async () => {
  const [plain, live] = [await h.event(), await h.event(LIVE)];
  const key = await h.call("service", "live_code_key", { p_event: live });
  const problem = (args) => scanProblem(server(), { orderId: ID, text: ID, now: NOW, ...args });
  assert.equal(await problem({ eventId: plain }), null);
  assert.equal(await problem({ eventId: live }), "copy");
  assert.equal(await problem({ eventId: live, text: await codeAt(0, ID, key) }), null);
  assert.equal(await problem({ eventId: live, text: await codeAt(-5, ID, key) }), "expired");
  assert.equal(await problem({ eventId: live, text: "3F2B9C1E" }), null);
  assert.equal(await problem({ eventId: live, orderId: null }), null);
});
