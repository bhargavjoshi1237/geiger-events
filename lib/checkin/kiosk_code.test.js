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
let h;
let register;
let event;
before(async () => {
  if (!harnessPath) return;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://db.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", EVENT_ACCESS_SECRET: "a-secret-for-this-test-only-0123456789" });
  h = await openDoor();
  globalThis.__kiosk = {
    rpc: async (name, args) => {
      const keys = Object.keys(args);
      const rows = await h.as("service", `select events.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as out`, Object.values(args));
      return rows.error ? { data: null, error: { message: rows.error } } : { data: rows[0].out, error: null };
    },
  };
  const { POST } = await import("../../app/api/e/[eventId]/register/route.js");
  globalThis.fetch = (url, init) => POST(new Request(new URL(url, "http://events.test"), init), { params: Promise.resolve({ eventId: event }) });
  register = (await import("../supabase/registrations.js")).registerForEvent;
  event = await h.event({ name: "Board dinner", visibility: "Private" });
});
after(async () => {
  await h?.db.close();
});

const guests = async () => Number((await h.one("select count(*) as n from events.registrations where event_id = $1", [event])).n);
const signUp = (email, more) => register({ eventId: event, name: "Walk In", email, source: "Kiosk", ...more });

test("the kiosk's own code lets a walk-in register at a private event", sql, async () => {
  const code = await h.role("kiosk");
  const res = await signUp("right@example.test", { staffCode: code });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.registration.status, "Confirmed");
  const saved = await h.one("select source, status from events.registrations where id = $1", [res.registration.id]);
  assert.deepEqual(saved, { source: "Kiosk", status: "Confirmed" });
});

test("the server checks the code itself, so calling yourself a kiosk isn't enough", sql, async () => {
  const live = await h.role("kiosk");
  const revoked = await h.role("kiosk");
  await h.db.query("update events.checkin_staff_roles set active = false where access_code = $1", [revoked]);
  const elsewhere = "1999999999";
  await h.db.query("insert into events.checkin_staff_roles (project_id, name, type, permissions, access_code, active) values ($1, 'Theirs', 'kiosk', '{}', $2, true)", [h.OTHER_PROJECT, elsewhere]);
  const before = await guests();
  for (const [label, staffCode] of [["no", undefined], ["empty", ""], ["wrong", `${live}0`], ["revoked", revoked], ["another project's", elsewhere]]) {
    const res = await signUp("wrong@example.test", { staffCode });
    assert.deepEqual([res.ok, res.code], [false, "private"], `${label} code`);
  }
  assert.equal(await guests(), before, "nobody was added");
});
