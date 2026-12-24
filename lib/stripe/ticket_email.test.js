import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "@/lib/orders/group_requests": js("export const groupApproval=async()=>globalThis.__shop?.approval;export const recordGroupOrder=async(...a)=>{(globalThis.__groups??=[]).push(a);};"),
  "@/lib/orders/invoices": js("export const sendAutomaticInvoice=async()=>{};"),
  "@/lib/orders/plans": js("export const openPlan=async(p)=>{(globalThis.__plans??=[]).push(p);};"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__ticketEmail.sent.push(m);return {ok:true};};"),
  "@/lib/notifications/server": stub("notifyPaymentUnfulfilled", "notifyRegistrationPending", "notifyTicketSold"),
  "@/lib/events/registration_answers": stub("splitRegistrationAnswers"),
  "@/lib/supabase/admin": stub("adminClient"),
  "@/lib/supabase/events": js("export const getEvent=async()=>globalThis.__ticketEmail.event;"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>globalThis.__ticketEmail.seats;"),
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
const { sendTicketConfirmation } = await import("./fulfill-checkout.js");

const order = { orderId: "o1", eventId: "e1", to: "ada@x.io", name: "Ada", quantity: 2, total: 98, eventUrl: "https://x.io/events/e/e1" };
const seated = new Map([["o1", { seats: [{ section: "A", row: "F", seat: "12" }, { section: "A", row: "F", seat: "13" }] }]]);

async function emailData({ seats, venue = "The Roxy" }) {
  globalThis.__ticketEmail = { sent: [], seats, event: { projectId: "p1", name: "Finals", date: "2026-12-30", venue, address: "12 Wharf Road" } };
  const result = await sendTicketConfirmation(order);
  assert.equal(result.ok, true);
  assert.equal(globalThis.__ticketEmail.sent.length, 1);
  return globalThis.__ticketEmail.sent[0].data;
}

test("a reserved seat is on the venue line and in its own variable", async () => {
  const data = await emailData({ seats: seated });
  assert.equal(data.venueName, "The Roxy · Sec A · Row F · Seats 12, 13");
  assert.equal(data.seatNote, "Sec A · Row F · Seats 12, 13");
  assert.equal(data.venueAddress, "12 Wharf Road");
});

test("the seat still shows when the event has no venue name", async () => {
  assert.equal((await emailData({ seats: seated, venue: "" })).venueName, "Sec A · Row F · Seats 12, 13");
});

test("an order without seats, or a failed seat read, still sends the ticket with the plain venue", async () => {
  for (const seats of [new Map(), null]) {
    const data = await emailData({ seats });
    assert.equal(data.venueName, "The Roxy");
    assert.equal(data.seatNote, "");
  }
});
