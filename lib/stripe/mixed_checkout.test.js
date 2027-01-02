import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// The whole path of a seated order with the outside world stubbed: the checkout route, what Stripe is sent, and what gets booked once it's paid.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "next/server": js("export const NextResponse={json:(body,init)=>Response.json(body,init)};export const after=(fn)=>{globalThis.__shop.later.push(fn);};"),
  "@/lib/orders/group_requests": js("export const groupApproval=async()=>globalThis.__shop?.approval;export const recordGroupOrder=async(...a)=>{(globalThis.__groups??=[]).push(a);};"),
  "@/lib/orders/invoices": js("export const sendAutomaticInvoice=async()=>{};"),
  "@/lib/orders/plans": js("export const openPlan=async(p)=>{(globalThis.__plans??=[]).push(p);};"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__shop.emails.push(m);return {ok:true};};"),
  "@/lib/notifications/server": stub("notifyPaymentUnfulfilled", "notifyRegistrationPending", "notifyTicketSold"),
  "@/lib/events/express_checkout": js("export const expressConfig=()=>({enabled:false});"),
  "@/lib/pay/card_rules": js("export const cardRulesFor=async()=>({});"),
  "@/lib/waitlist/serve": js("export const serveWaitlist=async()=>0;export const settleWaitlistPayment=null;export const eventAfterWaitlist=async(e)=>e;"),
  "@/lib/pay/server": js("export const channelParam=()=>'demo';export const projectPayments=async()=>({demoMode:true,cardProvider:'stripe',paypal:false});export const pay={};export const projectOrganization=()=>null;export const confirmChannel=async()=>true;export const channelFromParam=()=>({kind:'demo'});export const stripeForChannel=()=>({});"),
  "@/lib/stripe/branding": stub("checkoutBranding"),
  "@/lib/stripe/server": js("export const publishableKey=()=>'';export const isDemoConfigured=()=>true;export const isStripeConfigured=()=>true;export const getDemoStripe=()=>({coupons:{create:async(c)=>{globalThis.__shop.coupon=c;return {id:'c1'};}},checkout:{sessions:{create:async(s)=>{globalThis.__shop.session=s;return {url:'https://pay.test'};}}}});"),
  "@/lib/events/page_access/server": js("export const bookingRefusal=async(_r,id,o)=>{const g=globalThis.__shop;g.refusalAsked=[id,o];if(g.refusal==='down')throw new Error('down');return g.refusal||null;};"),
  "@/lib/checkout/late_refusal": stub("lateRefusal"),
  "@/lib/advertising/attribution": stub("noteVisitor"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async()=>{if(globalThis.__shop.unreadable)throw new Error('down');return globalThis.__shop.event;};"),
  "@/lib/memberships/at_checkout": js("export const memberAtCheckout=async()=>globalThis.__shop.member||null;"),
  "@/lib/orders/buyer_limit": js("export const buyerLimitProblem=async()=>globalThis.__shop.overLimit||'';"),
  "@/lib/supabase/admin": js("export const adminClient=()=>({rpc:async(...a)=>{globalThis.__shop.calls.push(a);return {data:globalThis.__shop.underLimit,error:null};},from:()=>{const q={select:()=>q,update:()=>q,eq:()=>q,is:()=>q,maybeSingle:async()=>({data:globalThis.__shop.map,error:null}),then:(ok)=>ok({data:null,error:null})};return q;}});"),
  "@/lib/supabase/discounts": js("export const discountBase=({price,qty,addonUnit})=>(price+addonUnit)*qty;export const validateEventDiscount=async(...a)=>{globalThis.__shop.asked=a;return globalThis.__shop.discount;};"),
  "@/lib/supabase/events": js("export const getEvent=async()=>globalThis.__shop.event;"),
  "@/lib/supabase/held_inventory": js("export const heldSeats=async()=>globalThis.__shop.seats;export const sectionPaint=async()=>globalThis.__shop.paint;export const rowState=async()=>globalThis.__shop.row;export const mapSections=async()=>[{id:'stalls',kind:'seated',x:0,y:0,width:50,height:20,rotation:0}];export const heldBooths=()=>null;export const soldSeatRows=()=>null;"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>new Map();"),
  "@/lib/supabase/orders": js("export const buyTicket=async(order)=>{globalThis.__shop.orders.push(order);return globalThis.__shop.booking;};"),
  "@/lib/supabase/registrations": js("export const registerForEvent=async()=>({status:'Confirmed'});"),
  "@/lib/supabase/ticket_questions": stub("linkTicketAnswers"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { POST } = await import("../../app/api/checkout/route.js");
const { fulfillPayment } = await import("../checkout/fulfill.js");

const seat = (n) => ({ seatId: `s${n}`, sectionId: "stalls", rowLabel: "A", seatMapId: "m1", kind: "standard", active: true, standing: false });

function shop(over = {}, event = {}) {
  globalThis.__shop = {
    orders: [],
    emails: [],
    later: [],
    calls: [],
    map: { config: { aspect: "1/1" } },
    seats: [seat(1), seat(2), seat(3)],
    paint: [{ sectionId: "stalls", rowLabel: null, seatId: null, levelId: "gold" }],
    row: null,
    discount: { ok: false },
    booking: { ok: true, orderId: "o1", created: true },
    event: {
      id: "e1",
      projectId: "p1",
      name: "Gala",
      status: "On Sale",
      tickets: [{ id: "adult", name: "Adult", price: 45 }, { id: "child", name: "Child", price: 20.01 }],
      seating: { seatMapId: "m1", sectionTiers: {}, levels: [{ id: "gold", ticketIds: ["adult", "child"] }] },
      ...event,
    },
    ...over,
  };
  return globalThis.__shop;
}

const order = (over = {}) =>
  POST(
    new Request("https://geiger.studio/api/checkout", {
      method: "POST",
      body: JSON.stringify({
        eventId: "e1",
        ticketId: "adult",
        name: "Ada",
        email: "ada@example.test",
        seatToken: "tok",
        seatTickets: { s2: "child" },
        returnUrl: "https://geiger.studio/events/e/e1?ref=x#tickets",
        ...over,
      }),
    }),
  );
const said = async (response) => [response.status, (await response.json()).error];

test("Stripe is charged line by line, and the paid order is booked with the same lines", async () => {
  const s = shop({ discount: { ok: true, code: "TEN", amount: 9 } });
  const response = await order({ discountCode: "ten", shownTotal: 101.01 });
  assert.equal(response.status, 200);
  assert.deepEqual(s.session.line_items.map((i) => [i.price_data.product_data.name, i.price_data.unit_amount, i.quantity]), [
    ["Adult · Gala", 4500, 2],
    ["Child · Gala", 2001, 1],
  ]);
  assert.equal(s.coupon.amount_off, 900);
  assert.deepEqual(s.asked[2].lines.map((l) => [l.ticketId, l.qty, l.unit]), [["adult", 2, 45], ["child", 1, 20.01]]);
  assert.equal(s.orders.length, 0);

  const paid = { id: "cs_1", payment_status: "paid", amount_total: 10101, currency: "usd", metadata: s.session.metadata };
  const result = await fulfillPayment("demo", "cs_1", { checkoutSession: paid, defer: () => {} });
  assert.equal(result.ticket, "2 × Adult, 1 × Child");
  const [booked] = s.orders;
  assert.deepEqual(booked.lines, [
    { ticketId: "adult", name: "Adult", qty: 2, price: 45, seatIds: ["s1", "s3"] },
    { ticketId: "child", name: "Child", qty: 1, price: 20.01, seatIds: ["s2"] },
  ]);
  assert.deepEqual([booked.ticketId, booked.quantity, booked.discountCode, booked.seatIds], [null, 3, "TEN", ["s1", "s3", "s2"]]);
});

test("one ticket through a level books as an ordinary order", async () => {
  const s = shop();
  await order({ seatTickets: { s1: "child", s2: "child", s3: "child" } });
  assert.deepEqual([s.session.metadata.ticketId, s.session.metadata.lines, s.session.line_items.length], ["child", undefined, 1]);
  await fulfillPayment("demo", "cs_1", { checkoutSession: { id: "cs_1", payment_status: "paid", metadata: s.session.metadata }, defer: () => {} });
  assert.deepEqual([s.orders[0].lines, s.orders[0].ticketId, s.orders[0].ticket], [null, "child", "Child"]);
});

test("the affiliate's code travels with the payment and is credited once the order is booked", async () => {
  const s = shop();
  await order({ affiliateRef: " anna-link " });
  assert.equal(s.session.metadata.affiliateRef, "anna-link");
  assert.equal(s.calls.length, 0);
  const pay = () => fulfillPayment("demo", "cs_1", { checkoutSession: { id: "cs_1", payment_status: "paid", metadata: s.session.metadata }, defer: () => {} });
  await pay();
  assert.deepEqual(s.calls, [["record_affiliate_sale", { p_order_id: "o1", p_ref: "anna-link", p_code: null }]]);

  s.calls = [];
  s.booking = { ok: false, soldOut: true };
  await pay();
  assert.equal(s.calls.length, 0);

  const plain = shop();
  await order({ affiliateRef: { $ne: 1 } });
  assert.equal("affiliateRef" in plain.session.metadata, false);
});

test("a time slot that lowers the price lowers the charge too", async () => {
  const s = shop({}, { slotBooking: { enabled: true }, slots: [{ id: "early", label: "Early", priceDelta: -5 }] });
  await order({ slotId: "early" });
  const listed = s.session.line_items.reduce((sum, i) => sum + i.price_data.unit_amount * i.quantity, 0);
  assert.equal(listed - s.coupon.amount_off, 9501);
});

test("tickets whose time slots don't overlap can't skip choosing one", async () => {
  const slots = [{ id: "am", label: "Morning", allowedTickets: ["adult"] }, { id: "pm", label: "Evening", allowedTickets: ["child"] }];
  const s = shop({}, { slotBooking: { enabled: true }, slots });
  assert.deepEqual(await said(await order()), [409, "Those tickets have different time slots. Please book them in separate orders."]);
  assert.equal(s.session, undefined);
  shop({}, { slotBooking: { enabled: true }, slots: [{ id: "all", label: "All day" }] });
  assert.deepEqual(await said(await order()), [400, "Please choose a time slot."]);
  const optional = shop({}, { slotBooking: { enabled: true, required: false }, slots });
  await order();
  assert.equal(optional.session.line_items.length, 2);
});

test("a free mixed order is booked with its lines and emailed once, after the answer", async () => {
  const free = { tickets: [{ id: "adult", name: "Adult", price: 0 }, { id: "child", name: "Child", price: 0 }] };
  const s = shop({ underLimit: true }, free);
  const response = await order({ affiliateRef: "anna-link" });
  assert.equal((await response.json()).free, true);
  assert.deepEqual(s.orders[0].lines.map((l) => [l.ticketId, l.qty]), [["adult", 2], ["child", 1]]);
  assert.equal(s.emails.length, 0);
  assert.equal(s.later.length, 1);
  await s.later[0]();
  assert.deepEqual(s.calls.filter(([name]) => name !== "allow_public_hit"), [["record_affiliate_sale", { p_order_id: "o1", p_ref: "anna-link", p_code: null }]]);
  assert.deepEqual([s.emails[0].to, s.emails[0].data.ticketType, s.emails[0].data.eventUrl], ["ada@example.test", "2 × Adult, 1 × Child", "https://geiger.studio/events/e/e1"]);

  const many = shop({ underLimit: false }, free);
  assert.equal((await order()).status, 429);
  assert.equal(many.orders.length, 0);

  const sold = shop({ underLimit: true, booking: { ok: false, soldOut: true } }, free);
  assert.equal((await order()).status, 409);
  assert.equal(sold.later.length, 0);
});

test("seats whose paint can't be read aren't sold", async () => {
  shop({ paint: null });
  assert.deepEqual(await said(await order()), [503, "Couldn't check the prices of your seats. Please try again."]);
  // An event without levels never asks for paint.
  const s = shop({ paint: null }, { seating: { seatMapId: "m1", sectionTiers: { stalls: "adult" } } });
  assert.equal((await order({ seatTickets: null })).status, 200);
  assert.equal(s.session.metadata.ticketId, "adult");
});

test("a lone seat is refused only when the organiser asked for that", async () => {
  const chair = (n, open = true) => ({ id: `s${n}`, sectionId: "stalls", rowLabel: "A", seatLabel: String(n), x: n * 2, y: 5, kind: "standard", open });
  // Choosing s1 to s3 strands s0 and s4, where s0 to s2 would strand nobody.
  const row = [chair(0), chair(1), chair(2), chair(3), chair(4), chair(5, false)];
  const seating = (noSingles) => ({ seating: { seatMapId: "m1", sectionTiers: {}, noSingles, levels: [{ id: "gold", ticketIds: ["adult", "child"] }] } });
  shop({ row }, seating(true));
  const [status, message] = await said(await order());
  assert.equal(status, 409);
  assert.match(message, /single seats on their own|on its own/);

  shop({ row }, seating(false));
  assert.equal((await order()).status, 200);
  shop({ row: null }, seating(true));
  assert.equal((await order()).status, 503);
  shop({ row, map: null }, seating(true));
  assert.equal((await order()).status, 503);
});

test("limits, stock and access codes cover every line", async () => {
  shop({}, { ticketSold: { child: 5 }, tickets: [{ id: "adult", name: "Adult", price: 45 }, { id: "child", name: "Child", price: 20, qty: 5 }] });
  assert.equal((await order()).status, 409);
  const gated = { ticketRules: { accessCode: true }, accessCodes: [{ code: "KIDS", ticketIds: ["child"] }] };
  shop({}, gated);
  assert.equal((await order()).status, 403);
  shop({}, gated);
  assert.equal((await order({ accessCode: ["KIDS"] })).status, 403);
  shop({}, gated);
  assert.equal((await order({ accessCode: "kids" })).status, 200);
});

test("someone who may not book is refused before anything is created", async () => {
  const s = shop({ refusal: { code: "blocked", status: 403, error: "This email address can't be used to register. Contact the organizer." } });
  assert.deepEqual(await said(await order()), [403, "This email address can't be used to register. Contact the organizer."]);
  assert.deepEqual(s.refusalAsked, ["e1", { email: "ada@example.test", guests: [], kind: "checkout" }]);
  assert.deepEqual([s.session, s.orders.length, s.calls.length], [undefined, 0, 0]);

  // The same for an order that costs nothing.
  const free = shop({ refusal: s.refusal }, { tickets: [{ id: "adult", name: "Adult", price: 0 }, { id: "child", name: "Child", price: 0 }] });
  assert.equal((await order()).status, 403);
  assert.equal(free.orders.length, 0);
});

test("nothing is sold while the rules can't be read", async () => {
  const s = shop({ refusal: "down" });
  assert.deepEqual(await said(await order()), [503, "Couldn't check whether you can book this event. Please try again."]);
  assert.equal(s.session, undefined);
});

const QUESTIONS = [
  { id: "size", label: "Shirt size", type: "select", options: ["S", "M"], required: true },
  { id: "bus", label: "Taking the bus?", type: "checkbox" },
  { id: "stop", label: "Which stop?", type: "text", requiredWhenShown: true, showWhen: { fieldId: "bus", equals: "true" } },
];

test("the server checks the form's answers and keeps only those it asked for", async () => {
  const s = shop({}, { questions: QUESTIONS, registrationForm: { id: "f1", code: "" } });
  for (const answers of [null, { size: "XXL" }, { size: "M", bus: true }]) assert.equal((await order({ answers })).status, 400);
  assert.equal(s.session, undefined);
  assert.equal((await order({ answers: { size: "M", stop: "hidden", extra: "x" }, formId: "someone-elses" })).status, 200);
  const extra = JSON.parse(s.session.metadata.extra ?? s.session.metadata.extra_0);
  assert.equal(extra.formId, "f1");
  assert.equal(extra.answers.size, "M");
  assert.ok(!("stop" in extra.answers) && !("extra" in extra.answers));
});

test("a form's registration code is needed, checked and limited", async () => {
  const form = { registrationForm: { id: "f1", code: "Spring" } };
  const s = shop({ underLimit: true }, form);
  assert.deepEqual(await said(await order()), [403, "Enter the registration code."]);
  assert.deepEqual(await said(await order({ formCode: "autumn" })), [403, "That registration code isn't right."]);
  assert.equal(s.session, undefined);
  assert.equal((await order({ formCode: " spring " })).status, 200);
  shop({ underLimit: false }, form);
  assert.equal((await order({ formCode: "spring" })).status, 429);
});

// Next refuses to run a "use client" function on the server, which the stubs above would hide.
test("the checkout route calls no browser-only code", () => {
  const read = (path) => readFileSync(new URL(path, root), "utf8");
  const imported = [...read("app/api/checkout/route.js").matchAll(/from "@\/([^"]+)"/g)].map((m) => `${m[1]}.js`);
  assert.ok(imported.includes("lib/supabase/discounts.js"));
  const browserOnly = imported.filter((path) => existsSync(new URL(path, root)) && /^\s*["']use client["']/.test(read(path)));
  assert.deepEqual(browserOnly, []);
});

test("with a waiting room, only a buyer whose turn it is can order, and booking ends the turn", async () => {
  const token = "a".repeat(43);
  const room = { waitingRoom: { enabled: true } };
  const waiting = shop({ underLimit: false }, room);
  const refused = await order({ lineToken: token });
  assert.deepEqual([refused.status, (await refused.json()).code, waiting.session], [409, "waiting_line", undefined]);

  const s = shop({ underLimit: true }, room);
  assert.equal((await order({ lineToken: token })).status, 200);
  const turn = s.session.metadata.turn;
  assert.match(turn, /^[0-9a-f]{64}$/);
  assert.deepEqual(s.calls[0], ["may_buy_now", { p_event: "e1", p_hash: turn }]);
  await fulfillPayment("demo", "cs_1", { checkoutSession: { id: "cs_1", payment_status: "paid", metadata: s.session.metadata }, defer: () => {} });
  assert.deepEqual(s.calls.at(-1), ["end_waiting_visit", { p_event: "e1", p_hash: turn, p_outcome: "bought" }]);

  // Without a waiting room nothing is asked and nothing extra is sent to Stripe.
  const plain = shop();
  await order({ lineToken: token });
  assert.deepEqual([plain.session.metadata.turn, plain.calls.some(([name]) => name === "may_buy_now")], [undefined, false]);
});
