import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Each selling rule from where the organiser sets it to what the checkout route answers and sends to whoever takes the payment.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "next/server": js("export const NextResponse={json:(body,init)=>Response.json(body,init)};export const after=()=>{};"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/advertising/attribution": stub("noteVisitor"),
  "@/lib/checkout/complete": stub("fileOrderRegistration", "sendNewOrderTickets"),
  "@/lib/checkout/start": js("export const startCheckout=async(input)=>{globalThis.__sell.sent=input;return {ok:true};};"),
  "@/lib/email/client": js("export const sendSuiteEmail=async()=>({ok:true});"),
  "@/lib/events/page_access/server": js("export const bookingRefusal=async(_r,_id,o)=>{globalThis.__sell.asked=o;return globalThis.__sell.refusal||null;};"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async()=>globalThis.__sell.event;"),
  "@/lib/memberships/at_checkout": js("export const memberAtCheckout=async()=>globalThis.__sell.member||null;"),
  "@/lib/orders/affiliate": stub("recordAffiliateSale"),
  "@/lib/pay/server": js("export const projectOrganization=async()=>'org1';export const projectPayments=async()=>globalThis.__sell.payments;const account={configured:true,accounts:{requireReady:async()=>({stripe_account_id:'acct_1'})}};export const pay={...account,gateway:()=>account};"),
  "@/lib/stripe/server": js("export const isDemoConfigured=()=>true;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sell.db;"),
  "@/lib/supabase/client": stub("createClient"),
  "./client": stub("createClient"),
  "./events": js("export const isSupabaseConfigured=()=>false;"),
  "@/lib/supabase/discounts": js("export const discountBase=()=>0;export const validateEventDiscount=async()=>globalThis.__sell.code||{ok:false};"),
  "@/lib/supabase/held_inventory": stub("heldSeats", "heldBooths", "mapSections", "rowState", "sectionPaint", "soldSeatRows"),
  "@/lib/supabase/orders": js("export const buyTicket=async(order)=>{globalThis.__sell.booked=order;return {ok:true,orderId:'o1',created:true};};"),
  "@/lib/waitlist/serve": js("export const eventAfterWaitlist=async(e)=>e;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    if (/^\.\/\w+$/.test(specifier) && !context.parentURL?.includes("node_modules")) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const { POST } = await import("../../app/api/checkout/route.js");
const { applySaleDefaults } = await import("../events/sale_defaults.js");
const { derivePricing } = await import("../../components/internal/screens/events/public_page/checkout/pricing.js");

const STRIPE = { demoMode: false, cardProvider: "stripe", paypal: false };
const PROVIDERS = {
  demo: { ...STRIPE, demoMode: true },
  stripe: STRIPE,
  square: { ...STRIPE, cardProvider: "square" },
  "stripe with paypal": { ...STRIPE, paypal: true },
};

// `settings` and `records` are what the organiser saved on the project's ticket screens.
function sell(event = {}, { settings = {}, records = {}, rows = {}, ...over } = {}) {
  const base = {
    id: "e1", projectId: "p1", name: "Gala", status: "On Sale", date: "2099-05-01", timezone: "UTC",
    tickets: [{ id: "a", name: "Adult", price: 50, ticketTypeId: "type" }, { id: "b", name: "Child", price: 20 }],
    ...event,
  };
  const saved = [];
  const table = (name) => {
    const q = new Proxy({}, {
      get: (_, method) => {
        if (method === "then") return (done) => done({ data: rows[name] || [], error: null });
        if (method === "insert" || method === "update") return (row) => (saved.push([name, row]), q);
        return () => q;
      },
    });
    return q;
  };
  globalThis.__sell = { event: applySaleDefaults(base, { settings, records }), payments: STRIPE, db: { from: table, rpc: async () => ({ data: true, error: null }) }, saved, ...over };
  return globalThis.__sell;
}
const ticketType = (config) => ({ records: { ticket_type: [{ id: "type", config }] } });
const order = async (over = {}) => {
  const response = await POST(
    new Request("https://geiger.studio/api/checkout", {
      method: "POST",
      body: JSON.stringify({ eventId: "e1", ticketId: "a", quantity: 1, name: "Ada", email: "ada@example.test", returnUrl: "https://geiger.studio/events/e/e1", ...over }),
    }),
  );
  return { status: response.status, ...(await response.json()) };
};
const due = (s) => s.sent.items.reduce((sum, i) => sum + i.amount * i.quantity, 0) - (s.sent.discount?.amountOff || 0);
const quoteOf = (s) => JSON.parse(Object.entries(s.sent.metadata).filter(([k]) => /^quote(_\d+)?$/.test(k)).map(([, v]) => v).join(""));

test("a ticket type's minimum and maximum per order are refused by the server", async () => {
  const s = sell({}, ticketType({ minPerOrder: 2, maxPerOrder: 4 }));
  const few = await order();
  assert.deepEqual([few.status, few.error], [409, "Please buy at least 2 Adult tickets per order."]);
  assert.match((await order({ quantity: 5 })).error, /up to 4/);
  assert.equal(s.sent, undefined);
  assert.equal((await order({ quantity: 2 })).status, 200);
});

test("a ticket type's sale dates are refused by the server, and a member's head start counts", async () => {
  const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
  sell({}, ticketType({ sales: { mode: "window", endAt: "2020-01-01" } }));
  assert.deepEqual((await order()).error, "Sales for Adult have closed.");
  const soon = ticketType({ sales: { mode: "window", startAt: inHours(5) } });
  sell({}, soon);
  assert.match((await order()).error, /isn't on sale yet/);
  const early = (headStartHours) => ({ ...soon, member: { percent: 0, headStartHours, planId: "m", planName: "Gold" } });
  sell({}, early(1));
  assert.equal((await order()).status, 409);
  sell({}, early(24));
  assert.equal((await order()).status, 200);
});

test("an access code set on a ticket type is needed to buy it", async () => {
  sell({}, ticketType({ accessCode: { enabled: true, code: "VIP" } }));
  assert.equal((await order()).status, 403);
  assert.equal((await order({ accessCode: "nope" })).status, 403);
  assert.equal((await order({ accessCode: "vip" })).status, 200);
  assert.equal((await order({ ticketId: "b" })).status, 200);
});

test("the limit per person counts earlier orders, but not cancelled or refunded ones", async () => {
  const records = { resale_rule: [{ id: "r", config: { maxPerBuyer: 3 } }] };
  const held = (over) => ({ id: "o0", quantity: 2, status: "confirmed", cancelled_at: null, total: 100, refunded_total: 0, ...over });
  sell({}, { records, rows: { event_orders: [held()] } });
  const over = await order({ quantity: 2 });
  assert.deepEqual([over.status, over.error], [409, "Each person can have up to 3 tickets for this event, and you already have 2."]);
  assert.equal((await order()).status, 200);
  sell({}, { records, rows: { event_orders: [held({ cancelled_at: "2026-01-01" }), held({ id: "o9", refunded_total: 100 })] } });
  assert.equal((await order({ quantity: 3 })).status, 200);
});

test("a blocked person is refused, and the other people on a group order are checked too", async () => {
  const group = { settings: { group_purchase: { enabled: true, minSeats: 2 } } };
  const s = sell({}, { ...group, refusal: { code: "blocked_guest", status: 403, error: "One of the people on this order can't be registered." } });
  const attendees = [{ name: "Ada", email: "ada@example.test" }, { name: "Bo", email: "bo@example.test" }];
  assert.equal((await order({ quantity: 2, attendees })).status, 403);
  assert.deepEqual(s.asked.guests, ["ada@example.test", "bo@example.test"]);
  assert.equal(s.sent, undefined);
});

test("a group order waits for the organiser when they asked for that", async () => {
  const settings = { group_purchase: { enabled: true, minSeats: 3, requireApproval: true } };
  const s = sell({}, { settings });
  const waiting = await order({ quantity: 3 });
  assert.equal(waiting.pending, true);
  assert.deepEqual([s.sent, s.saved[0][0], s.saved[0][1].seats], [undefined, "group_purchases", 3]);
  const approved = sell({}, { settings, rows: { group_purchases: [{ id: "g1", status: "Confirmed", seats: 3 }] } });
  assert.equal((await order({ quantity: 3 })).status, 200);
  assert.equal(approved.sent.metadata.groupRequest, "g1");
  sell({}, { settings });
  assert.equal((await order({ quantity: 2 })).pending, undefined);
});

// Everything that changes a price at once.
const PRICED = {
  records: { pricing_rule: [{ id: "d", kind: "time", config: { trigger: "on_date", at: "2020-01-01", direction: "increase", adjustment: "percent", value: 10 } }] },
  member: { percent: 20, headStartHours: 0, freeAddons: false, planId: "m", planName: "Gold", portalId: "u1" },
};
const withTax = (s) => Object.assign(s.event, { tax: { inclusive: false, rates: [{ id: "vat", name: "VAT", percent: 10, tickets: true, addons: true }] } }) && s;

test("dynamic price, member discount and tax add up to the same charge at every provider", async () => {
  for (const [name, payments] of Object.entries(PROVIDERS)) {
    const s = withTax(sell({}, { ...PRICED, payments }));
    assert.equal((await order({ quantity: 2, shownTotal: 96.8 })).status, 200, name);
    // 2 × 55, less 20% for members, plus 10% tax.
    assert.deepEqual([due(s), quoteOf(s).total], [9680, 9680], name);
    assert.deepEqual([quoteOf(s).record.member.amount, quoteOf(s).record.tax.amount], [22, 8.8], name);
  }
});

test("a discount code only counts while the event's Discounts switch is on", async () => {
  const code = { ok: true, id: "d1", code: "SAVE", discountType: "fixed", value: 10, amount: 10 };
  const on = sell({}, { code });
  assert.equal((await order({ discountCode: "SAVE" })).status, 200);
  assert.equal(due(on), 4000);
  const off = sell({ discountSettings: { enabled: false } }, { code });
  assert.equal((await order({ discountCode: "SAVE" })).status, 200);
  assert.equal(due(off), 5000);
});

test("a price that went up since the page was opened is never charged", async () => {
  const s = withTax(sell({}, PRICED));
  assert.equal((await order({ quantity: 2, shownTotal: 80 })).status, 409);
  assert.equal(s.sent, undefined);
});

const PLAN = { settings: { payment_plan: { enabled: true, installments: 2, depositPercent: 20, cadence: "monthly" } } };

test("Stripe takes the deposit of a payment plan and keeps the card; the other providers refuse it clearly", async () => {
  for (const name of ["stripe", "demo", "stripe with paypal"]) {
    const s = sell({}, { ...PLAN, payments: PROVIDERS[name] });
    assert.equal((await order({ quantity: 2, payInParts: true })).status, 200, name);
    assert.deepEqual([due(s), s.sent.keepCard, s.sent.also, quoteOf(s).plan.installments.map((p) => p.amount)], [2000, true, null, [4000, 4000]], name);
  }
  const s = sell({}, { ...PLAN, payments: PROVIDERS.square });
  const refused = await order({ quantity: 2, payInParts: true });
  assert.deepEqual([refused.status, refused.error, s.sent], [409, "This order can't be paid in parts. Please pay it in full.", undefined]);
  assert.equal((await order({ quantity: 2 })).status, 200);
});

test("another currency is charged at the organiser's rate, and refused where the account can't take it", async () => {
  const records = { currency: [{ id: "c", config: { code: "EUR", rate: 0.9 } }] };
  const s = sell({}, { records });
  assert.equal((await order({ payCurrency: "eur" })).status, 200);
  assert.deepEqual([due(s), s.sent.currency, quoteOf(s).currency, quoteOf(s).total], [4500, "eur", "usd", 5000]);
  assert.deepEqual(quoteOf(s).charge, { currency: "eur", amount: 45, rate: 0.9 });
  sell({}, { records, payments: PROVIDERS.square });
  assert.equal((await order({ payCurrency: "eur" })).status, 409);
  sell({}, { records });
  assert.equal((await order({ payCurrency: "gbp" })).status, 409);
  sell({}, { ...PLAN, records });
  assert.match((await order({ payCurrency: "eur", payInParts: true })).error, /event's own currency/);
});

// Choices that belong to the ticket, beside things added to the order.
const BOTH = {
  offerings: [{ id: "meal", name: "Meal", enabled: true, appliesTo: "all", selectionType: "single", required: true, options: [{ id: "fish", label: "Fish", price: 12 }, { id: "soup", label: "Soup", price: 0 }] }],
  purchasables: [{ id: "shirt", name: "T-shirt", price: 15, pickType: "quantity", enabled: true }, { id: "park", name: "Parking", price: 5, pickType: "toggle", enabled: true }],
};
const CHOSEN = { selections: [{ offering: "Meal", choices: [{ label: "Fish" }] }], purchasables: [{ id: "shirt", quantity: 2 }] };

test("an event with offerings and purchasables shows, charges and records both", async () => {
  const s = sell(BOTH);
  const page = derivePricing({ event: s.event, ticket: s.event.tickets[0], qty: 2, selections: { meal: "fish" }, purSelections: { shirt: 2 }, donationAmount: 0, remaining: 10 });
  assert.deepEqual([page.offerings.length, page.visiblePurs.length, page.total], [1, 2, 184]);
  assert.equal((await order({ quantity: 2, ...CHOSEN, shownTotal: page.total })).status, 200);
  assert.equal(due(s), 18400);
  const extra = JSON.parse(s.sent.metadata.extra);
  assert.deepEqual([extra.selections[0].choices, extra.purchasables.map((p) => [p.id, p.quantity])], [[{ label: "Fish", price: 12 }], [["shirt", 2]]]);
});

test("a required choice can't be skipped because the event also has purchasables", async () => {
  const s = sell(BOTH);
  const skipped = await order({ purchasables: CHOSEN.purchasables });
  assert.deepEqual([skipped.status, skipped.error, s.sent], [400, "Please choose an option for Meal.", undefined]);
  sell({ ...BOTH, purchasables: [{ ...BOTH.purchasables[1], required: true }] });
  assert.equal((await order({ selections: CHOSEN.selections })).error, "Please add Parking.");
});

test("a choice saved without ticket types is for all of them, as its editor says", async () => {
  const s = sell({ ...BOTH, offerings: [{ ...BOTH.offerings[0], appliesTo: undefined }] });
  assert.equal((await order()).error, "Please choose an option for Meal.");
  assert.equal((await order(CHOSEN)).status, 200);
  assert.equal(due(s), 9200);
});

test("a free order records both too", async () => {
  const s = sell({ ...BOTH, tickets: [{ id: "a", name: "Adult", price: 0 }], purchasables: [{ id: "pin", name: "Pin", price: 0, pickType: "toggle" }] });
  const clientRef = "0b6cdb0e-0000-4000-8000-000000000001";
  assert.equal((await order({ selections: [{ offering: "Meal", choices: [{ label: "Soup" }] }], purchasables: [{ id: "pin", quantity: 1 }], clientRef })).free, true);
  assert.deepEqual([s.booked.selections[0].offering, s.booked.purchasables[0].id, s.booked.clientRef], ["Meal", "pin", clientRef]);
});
