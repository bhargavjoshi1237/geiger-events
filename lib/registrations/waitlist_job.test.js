import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__guests.db;"),
  "@/lib/email/notifications": js("export const isNotificationEnabled=async()=>globalThis.__guests.emailOn;"),
  "@/lib/events/rsvp/server": js("export const EVENT_FIELDS='id',REGISTRATION_FIELDS='id';export const sendRsvpEmail=async(kind,{registration})=>{globalThis.__guests.mail.push([kind,registration.id]);return{ok:true};};"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://x.test';"),
};
registerHooks({ resolve: (specifier, context, next) => (Object.hasOwn(mocks, specifier) ? { url: mocks[specifier], shortCircuit: true } : next(specifier, context)) });
const { runWaitlist } = await import("./waitlist_job.js");

const now = new Date("2030-01-01T10:00:00.000Z");
const due = (over = {}) => ({
  eventId: "e1", projectId: "p1", open: 1, rules: { autoPromote: true, claimWindowHours: 2 }, sells: false, approval: false,
  queue: [{ id: "ann", party: 1, position: 1, hasEmail: true }, { id: "bob", party: 1, position: 2, hasEmail: true }], ...over,
});

let state;
beforeEach(() => {
  state = globalThis.__guests = { calls: [], mail: [], emailOn: true, answers: { expire_waitlist_offers: 0, rsvp_waitlist_due: [due()], offer_rsvp_place: true }, offers: [] };
  const table = (name) => {
    const data = name === "events" ? [{ id: "e1", metadata: {} }] : state.offers;
    const query = new Proxy({}, { get: (_, key) => (key === "then" ? (done) => done({ data, error: null }) : () => query) });
    return query;
  };
  state.db = {
    from: table,
    rpc: async (name, args) => {
      state.calls.push(args ? [name, args] : [name]);
      return Object.hasOwn(state.answers, name) ? { data: state.answers[name], error: null } : { data: null, error: { message: `no function ${name}` } };
    },
  };
});

test("old offers end first, then the next guest in line is offered the free place", async () => {
  state.answers.expire_waitlist_offers = 1;
  assert.deepEqual(await runWaitlist({ now }), { expired: 1, offered: 1, confirmed: 0, emailed: 0 });
  assert.deepEqual(state.calls, [["expire_waitlist_offers"], ["rsvp_waitlist_due", { p_limit: 200 }], ["offer_rsvp_place", { p_registration: "ann", p_expires: "2030-01-01T12:00:00.000Z" }]]);
});

test("a place is given outright when the offer email is switched off", async () => {
  state.emailOn = false;
  assert.deepEqual(await runWaitlist({ now }), { expired: 0, offered: 0, confirmed: 1, emailed: 0 });
  assert.deepEqual(state.calls.at(-1), ["offer_rsvp_place", { p_registration: "ann", p_expires: null }]);
});

test("a place that went in the meantime isn't counted, and offers not emailed yet are", async () => {
  state.answers.offer_rsvp_place = false;
  state.offers = [{ id: "cy", event_id: "e1", metadata: {} }];
  assert.deepEqual(await runWaitlist({ now }), { expired: 0, offered: 0, confirmed: 0, emailed: 1 });
  assert.deepEqual(state.mail, [["offer", "cy"]]);
});

test("a database that can't answer makes the run fail", async () => {
  delete state.answers.rsvp_waitlist_due;
  await assert.rejects(runWaitlist({ now }), /rsvp_waitlist_due: no function/);
});
