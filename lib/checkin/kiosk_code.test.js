import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";

import { harnessPath, openDoor } from "./door_harness.js";

// A walk-in registering at the kiosk of a private event: the page's own call, through the real route, to the real SQL functions.
const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const after=()=>{};"),
  "next/headers": js("export const cookies=async()=>({get:()=>undefined});"),
  "@/lib/advertising/attribution": js("export const noteVisitor=async()=>{};"),
  "@/lib/email/notifications": js("export const isNotificationEnabled=async()=>false;"),
  "@/lib/events/rsvp/server": js("export const rsvpNotice=()=>'';export const loadEventRow=async()=>null;export const loadRegistration=async()=>null;export const sendRsvpEmail=async()=>({ok:false});export const knownGuest=async()=>({});"),
  "@/lib/portal/memberships": js("export const activeMemberships=async()=>[];"),
  "@/lib/portal/session": js("export const getSessionMember=async()=>null;"),
  "@/lib/sourcing/server": js("export const UUID_RE=/^[0-9a-f-]{36}$/i;export const json=(b,status=200)=>Response.json(b,{status});export const userClient=async()=>null;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__kiosk;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    if (specifier.startsWith("./") && !/\.\w+$/.test(specifier) && !context.parentURL?.includes("/node_modules/")) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
const KIOSK_ON = { kiosk: { enabled: true } };
let h;
let register;
let event;
let broken = "";
// One call at a time: the route asks two questions at once, and the test database has a single connection.
let line = Promise.resolve();
const ask = async (name, args) => {
  if (name === broken) return { data: null, error: { message: "the database is away" } };
  const keys = Object.keys(args);
  const rows = await h.as("service", `select events.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as out`, Object.values(args));
  return rows.error ? { data: null, error: { message: rows.error } } : { data: rows[0].out, error: null };
};
// The route also looks up how many wrong codes this network has typed.
const wrongCodes = () => {
  const q = { select: () => q, eq: (_, key) => ((q.key = key), q) };
  q.maybeSingle = () => (line = line.then(async () => ({ data: (await h.one("select hits, window_start from events.public_rate_limits where key = $1", [q.key])) || null, error: null })));
  return q;
};
const dinner = (over) => h.event({ name: "Board dinner", visibility: "Private", metadata: { checkinDoorKiosk: { kiosk: true } }, ...over });

before(async () => {
  if (!harnessPath) return;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://db.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", EVENT_ACCESS_SECRET: "a-secret-for-this-test-only-0123456789" });
  h = await openDoor();
  globalThis.__kiosk = { from: wrongCodes, rpc: (name, args) => (line = line.then(() => ask(name, args))) };
  const { POST } = await import("../../app/api/e/[eventId]/register/route.js");
  globalThis.fetch = (url, init) => POST(new Request(new URL(url, "http://events.test"), init), { params: Promise.resolve({ eventId: url.match(/\/api\/e\/([^/]+)\/register$/)[1] }) });
  register = (await import("../supabase/registrations.js")).registerForEvent;
  await h.settings(KIOSK_ON);
  event = await dinner();
});
after(async () => {
  await h?.db.close();
});

const guests = async (at = event) => Number((await h.one("select count(*) as n from events.registrations where event_id = $1", [at])).n);
const signUp = (email, more) => register({ eventId: event, name: "Walk In", email, source: "Kiosk", ...more });
// Treated as any visitor: a private event stays closed and nobody is added.
const turnedAway = async (label, staffCode, at = event) => {
  const res = await signUp("wrong@example.test", { eventId: at, staffCode });
  assert.deepEqual([res.ok, res.code], [false, "private"], label);
  assert.equal(await guests(at), 0, `${label}: nobody was added`);
};

test("the kiosk's own code lets a walk-in register at a private event", sql, async () => {
  const code = await h.role("kiosk");
  const res = await signUp("right@example.test", { staffCode: code });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.registration.status, "Confirmed");
  const saved = await h.one("select source, status from events.registrations where id = $1", [res.registration.id]);
  assert.deepEqual(saved, { source: "Kiosk", status: "Confirmed" });
});

test("a wrong code is no code: calling yourself a kiosk isn't enough", sql, async () => {
  const at = await dinner();
  const live = await h.role("kiosk");
  const revoked = await h.role("kiosk");
  await h.db.query("update events.checkin_staff_roles set active = false where access_code = $1", [revoked]);
  for (const [label, staffCode] of [["no code", undefined], ["empty", ""], ["not text", { code: live }], ["wrong", `${live}0`], ["revoked", revoked]]) await turnedAway(label, staffCode, at);
});

test("a scanning or issue desk code doesn't work as a kiosk code", sql, async () => {
  const at = await dinner();
  await turnedAway("staff", await h.role("staff", { canSell: true, canOverride: true }), at);
  await turnedAway("issue desk", await h.role("issue"), at);
});

test("a kiosk code only works at its own project's events", sql, async () => {
  const theirs = "1999999999";
  await h.db.query("insert into events.checkin_settings (project_id, config) values ($1, $2) on conflict (project_id) do update set config = excluded.config", [h.OTHER_PROJECT, JSON.stringify(KIOSK_ON)]);
  await h.db.query("insert into events.checkin_staff_roles (project_id, name, type, permissions, access_code, active) values ($1, 'Theirs', 'kiosk', '{}', $2, true)", [h.OTHER_PROJECT, theirs]);
  await turnedAway("their code at our event", theirs, await dinner());
  const away = await dinner({ project_id: h.OTHER_PROJECT });
  await turnedAway("our code at their event", await h.role("kiosk"), away);
  assert.equal((await signUp("home@example.test", { eventId: away, staffCode: theirs })).ok, true, "their code at their event");
});

test("a kiosk that is switched off, or may not register, isn't a kiosk", sql, async () => {
  const code = await h.role("kiosk");
  await turnedAway("off for the event", code, await dinner({ metadata: { checkinDoorKiosk: { kiosk: false } } }));
  await turnedAway("never set for the event", code, await dinner({ metadata: {} }));
  const at = await dinner();
  try {
    await h.settings({ kiosk: { enabled: false } });
    await turnedAway("off for the project", code, at);
    await h.settings({ kiosk: { enabled: true, actions: { register: false } } });
    await turnedAway("Register is off", code, at);
  } finally {
    await h.settings(KIOSK_ON);
  }
  assert.equal((await signUp("back@example.test", { eventId: at, staffCode: code })).ok, true, "on again");
});

test("guessing codes runs into the visitors' limit, while the kiosk itself carries on", sql, async () => {
  const at = await dinner();
  const code = await h.role("kiosk");
  for (let i = 0; i < 20; i += 1) await turnedAway(`guess ${i + 1}`, `${code}${i}`, at);
  const over = await signUp("wrong@example.test", { eventId: at, staffCode: `${code}20` });
  assert.deepEqual([over.ok, over.code], [false, undefined]);
  assert.match(over.error, /Too many tries/);
  assert.equal((await signUp("real@example.test", { eventId: at, staffCode: code })).ok, true);
});

test("a check that can't be made refuses, even at a public event", sql, async () => {
  const at = await dinner({ visibility: "Public" });
  const code = await h.role("kiosk");
  for (const name of ["checkin_validate_code", "door_rules"]) {
    broken = name;
    try {
      assert.equal((await signUp("down@example.test", { eventId: at, staffCode: code })).ok, false, name);
    } finally {
      broken = "";
    }
  }
  assert.equal(await guests(at), 0);
  assert.equal((await signUp("down@example.test", { eventId: at, staffCode: code })).ok, true, "once it answers again");
});
