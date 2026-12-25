import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const db = `const g=globalThis.__group;const q=(one)=>{const b={select:()=>b,update:()=>b,eq:()=>b,maybeSingle:async()=>({data:g.orders.find((o)=>o.id==='o1')}),then:(ok)=>Promise.resolve({data:g.orders,error:null}).then(ok)};return b;};`;
const mocks = {
  "@/lib/orders/group_requests": js("export const groupApproval=async()=>globalThis.__shop?.approval;export const recordGroupOrder=async(...a)=>{(globalThis.__groups??=[]).push(a);};"),
  "@/lib/orders/invoices": js("export const sendAutomaticInvoice=async()=>{};"),
  "@/lib/orders/plans": js("export const openPlan=async(p)=>{(globalThis.__plans??=[]).push(p);};"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__group.sent.push(m);return {ok:true};};"),
  "@/lib/notifications/server": stub("notifyPaymentUnfulfilled", "notifyRegistrationPending", "notifyTicketSold"),
  "@/lib/events/registration_answers": stub("splitRegistrationAnswers"),
  "@/lib/supabase/admin": js(`export const adminClient=()=>{${db}return {from:()=>q()};};`),
  "@/lib/supabase/events": js("export const getEvent=async()=>globalThis.__group.event;"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>new Map();"),
  "@/lib/supabase/orders": stub("buyTicket"),
  "@/lib/supabase/registrations": stub("registerForEvent"),
  "@/lib/supabase/ticket_questions": stub("linkTicketAnswers"),
  "@/lib/pay/server": stub("confirmChannel", "stripeForChannel"),
  "@/lib/stripe/late_refusal": stub("lateRefusal"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { sendNewOrderTickets } = await import("./fulfill-checkout.js");

const row = (id, email, metadata = {}) => ({ id, buyer_name: id, buyer_email: email, ticket_name: "GA", quantity: 1, total: 10, metadata });
const group = (organizer) => ({ group: { id: "g1", size: 2, organizer } });
const message = { orderId: "o1", eventId: "e1", to: "boss@x.io", name: "Boss", ticketName: "GA", quantity: 2, total: 20, eventUrl: "https://x.io/events/e/e1" };

async function sent(orders, event = { projectId: "p1", name: "Gala" }, patch = {}) {
  globalThis.__group = { orders, event, sent: [] };
  await sendNewOrderTickets({ ...message, ...patch });
  return globalThis.__group.sent;
}

test("each attendee of a group order gets their own ticket, and so does a buyer who isn't one of them", async () => {
  const mails = await sent([row("o1", "ann@x.io", group("boss@x.io")), row("o2", "bo@x.io", group("boss@x.io"))]);
  assert.deepEqual(mails.map((m) => m.to), ["ann@x.io", "bo@x.io", "boss@x.io"]);
  assert.match(mails[1].data.qrUrl, /\/ticket\/o2\/qr$/);
  assert.equal(new Set(mails.map((m) => m.idempotencyKey)).size, 3);
});

test("a buyer who is also an attendee isn't emailed twice", async () => {
  const mails = await sent([row("o1", "Boss@x.io", group("boss@x.io")), row("o2", "bo@x.io", group("boss@x.io"))]);
  assert.deepEqual(mails.map((m) => m.to), ["Boss@x.io", "bo@x.io"]);
});

test("a plain order sends one email", async () => {
  assert.deepEqual((await sent([row("o1", "boss@x.io")])).map((m) => m.to), ["boss@x.io"]);
});

test("an online event's ticket carries the join link", async () => {
  const [mail] = await sent([row("o1", "boss@x.io")], { projectId: "p1", name: "Gala", type: "Online", hybrid: { joinLink: "https://zoom.us/j/1" } });
  assert.equal(mail.data.venueName, "Online");
  assert.equal(mail.data.venueAddress, "https://zoom.us/j/1");
});

test("the RSVP confirmation switch stops free tickets only", async () => {
  const event = { projectId: "p1", name: "Gala", rsvp: { sendConfirmation: false } };
  assert.equal((await sent([row("o1", "boss@x.io")], event, { total: 0 })).length, 0);
  assert.equal((await sent([row("o1", "boss@x.io")], event)).length, 1);
});
