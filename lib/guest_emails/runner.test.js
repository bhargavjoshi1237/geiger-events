import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{const g=globalThis.__mail;g.sent.push(m);return g.result;};"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__mail.db;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { runGuestEmails } = await import("./runner.js");

const event = { id: "e1", project_id: "p1", name: "Gala", status: "On Sale", type: "In-person", event_date: "2099-01-01", metadata: {} };
const mail = (id, kind, ref = {}, to = "ada@x.io") => ({ id, kind, ref, project_id: "p1", event_id: "e1", to_email: to, attempts: 1, send_after: new Date().toISOString() });

async function run(mails, { registrations = [], orders = [], result = { ok: true, id: "m1" } } = {}) {
  const saved = {};
  let claimed = false;
  const table = (name) => {
    let patch = null;
    const b = {
      select: () => b, in: () => b, eq: (_c, id) => { if (patch) saved[id] = patch; return b; }, update: (p) => { patch = p; return b; },
      then: (done) => Promise.resolve({ data: { events: [event], registrations, event_orders: orders, order_refunds: [] }[name] || [], error: null }).then(done),
    };
    return b;
  };
  const db = {
    from: table,
    rpc: async (fn) => {
      if (fn === "guest_email_context") return { data: { registrations, orders }, error: null };
      const data = claimed ? [] : mails;
      claimed = true;
      return { data, error: null };
    },
  };
  globalThis.__mail = { sent: [], result, db };
  const outcome = await runGuestEmails();
  return { sent: globalThis.__mail.sent, saved, outcome };
}

test("a registered guest without an order gets their details and a code to show", async () => {
  const registrations = [{ id: "r1", event_id: "e1", name: "Ada", email: "Ada@x.io", status: "Confirmed" }];
  const { sent, saved, outcome } = await run([mail("m1", "registration_confirmed", { registrationId: "r1" })], { registrations });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template, "events.registration_confirmed");
  assert.equal(sent[0].idempotencyKey, "guest-email:m1");
  assert.match(sent[0].html, /\/api\/checkout\/registration\/r1\/qr/);
  assert.equal(saved.m1.status, "sent");
  assert.equal(outcome.sent, 1);
});

test("an order in the same name covers it, whatever the capitals", async () => {
  const registrations = [{ id: "r1", event_id: "e1", email: "ada@x.io", status: "Confirmed" }];
  const { sent, saved } = await run([mail("m1", "registration_confirmed", { registrationId: "r1" })], { registrations, orders: [{ id: "o1", event_id: "e1", buyer_email: "ADA@x.io", status: "confirmed" }] });
  assert.equal(sent.length, 0);
  assert.equal(saved.m1.status, "skipped");
});

test("a missing email key leaves the message queued with the reason", async () => {
  const registrations = [{ id: "r1", event_id: "e1", email: "ada@x.io", status: "Pending" }];
  const { saved } = await run([mail("m1", "registration_pending", { registrationId: "r1" })], { registrations, result: { ok: false, error: "not_configured" } });
  assert.equal(saved.m1.status, "queued");
  assert.equal(saved.m1.last_error, "not_configured");
});

test("an approved guest is going when there's nothing to buy, and is asked to book when there is", async () => {
  process.env.EVENT_ACCESS_SECRET ||= "test-secret";
  const id = "11111111-1111-4111-8111-111111111111";
  const registrations = [{ id, event_id: "e1", name: "Ada", email: "ada@x.io", status: "Confirmed", party_size: 2, metadata: {} }];
  const approved = () => run([mail("m1", "registration_approved", { registrationId: id, previous: "Pending" })], { registrations });
  const { sent: [going] } = await approved();
  assert.match(going.subject, /You're going to Gala/);
  assert.match(going.html, /confirmed for 2 people/);
  assert.match(going.html, new RegExp(`/e/e1/rsvp/${id}\\.`));
  assert.doesNotMatch(going.html, /Finish/);

  event.metadata = { tickets: [{ id: "t1", name: "GA", price: 10 }] };
  const { sent: [book] } = await approved();
  event.metadata = {};
  assert.match(book.subject, /approved for Gala/);
  assert.match(book.html, /Finish booking/);
});
