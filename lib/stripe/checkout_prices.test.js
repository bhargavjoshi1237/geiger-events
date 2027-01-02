import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// What the checkout route asks Stripe to charge, with the outside world stubbed.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "next/server": js("export const NextResponse={json:(body,init)=>Response.json(body,init)};export const after=()=>{};"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/advertising/attribution": stub("noteVisitor"),
  "@/lib/events/page_access/server": js("export const bookingRefusal=async()=>null;"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async()=>globalThis.__shop.event;"),
  "@/lib/memberships/at_checkout": js("export const memberAtCheckout=async()=>globalThis.__shop.member||null;"),
  "@/lib/orders/affiliate": stub("recordAffiliateSale"),
  "@/lib/orders/buyer_limit": js("export const buyerLimitProblem=async()=>'';"),
  "@/lib/orders/group_requests": stub("groupApproval", "recordGroupOrder"),
  "@/lib/events/express_checkout": js("export const expressConfig=()=>({enabled:false});"),
  "@/lib/pay/card_rules": js("export const cardRulesFor=async()=>({});"),
  "@/lib/pay/server": js("export const channelParam=()=>'demo';export const projectPayments=async()=>({demoMode:true,cardProvider:'stripe',paypal:false});export const pay={};export const projectOrganization=()=>null;"),
  "@/lib/stripe/branding": stub("checkoutBranding"),
  "@/lib/checkout/complete": stub("fileOrderRegistration", "sendNewOrderTickets"),
  "@/lib/stripe/server": js("export const publishableKey=()=>'';export const isDemoConfigured=()=>true;export const isStripeConfigured=()=>true;export const getDemoStripe=()=>({coupons:{create:async(c)=>{globalThis.__shop.coupon=c;return {id:'c1'};}},checkout:{sessions:{create:async(s)=>{globalThis.__shop.session=s;return {url:'https://pay.test'};}}}});"),
  "@/lib/supabase/admin": js("export const adminClient=()=>({});"),
  "@/lib/supabase/client": js("export const createClient=()=>({rpc:async(name,args)=>{globalThis.__shop.asked=[name,args];return {data:[globalThis.__shop.discount],error:null};}});"),
  "./client": js("export const createClient=()=>({rpc:async(name,args)=>{globalThis.__shop.asked=[name,args];return {data:[globalThis.__shop.discount],error:null};}});"),
  "./events": js("export const isSupabaseConfigured=()=>true;"),
  "@/lib/supabase/events": js("export const getEvent=async()=>globalThis.__shop.event;"),
  "@/lib/supabase/held_inventory": stub("heldSeats", "heldBooths", "mapSections", "rowState", "sectionPaint", "soldSeatRows"),
  "@/lib/waitlist/serve": js("export const eventAfterWaitlist=async(e)=>e;"),
  "@/lib/supabase/orders": stub("buyTicket"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    // Some modules import their neighbour without the extension, which only the bundler accepts.
    if (/^\.\/\w+$/.test(specifier) && !context.parentURL?.includes("node_modules")) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const { POST } = await import("../../app/api/checkout/route.js");

function shop(event = {}, discount = { ok: false }) {
  globalThis.__shop = {
    discount,
    event: { id: "e1", projectId: "p1", name: "Gala", status: "On Sale", tickets: [{ id: "adult", name: "Adult", price: 45 }], ...event },
  };
  return globalThis.__shop;
}
const order = (over = {}) =>
  POST(
    new Request("https://geiger.studio/api/checkout", {
      method: "POST",
      body: JSON.stringify({ eventId: "e1", ticketId: "adult", quantity: 2, name: "Ada", email: "ada@example.test", returnUrl: "https://geiger.studio/events/e/e1", ...over }),
    }),
  );
const charged = (s) => s.session.line_items.map((i) => [i.price_data.product_data.name, i.price_data.unit_amount, i.quantity]);
// What the buyer pays in cents: every line, less what comes off as a discount.
const paid = (s) => charged(s).reduce((sum, [, amount, qty]) => sum + amount * qty, 0) - (s.coupon?.amount_off || 0);
const slots = (priceDelta) => ({ slotBooking: { enabled: true }, slots: [{ id: "early", label: "Early", priceDelta }] });

test("a time slot that lowers the price lowers the charge", async () => {
  const s = shop(slots(-5));
  assert.equal((await order({ slotId: "early", shownTotal: 80 })).status, 200);
  assert.equal(paid(s), 8000);
});

test("a time slot that raises the price is still its own line", async () => {
  const s = shop(slots(5));
  await order({ slotId: "early", shownTotal: 100 });
  assert.deepEqual(charged(s), [["Adult · Gala", 4500, 2], ["Time slot: Early", 500, 2]]);
});

test("a cheaper slot and a bought extra add up to what the buyer was shown", async () => {
  const s = shop({ ...slots(-5), offerings: [{ name: "Meal", enabled: true, appliesTo: "all", selectionType: "single", options: [{ label: "Lunch", price: 3 }] }] });
  await order({ slotId: "early", selections: [{ offering: "Meal", choices: [{ label: "Lunch" }] }], shownTotal: 86 });
  assert.equal(paid(s), 8600);
});

test("a code and a cheaper slot each come off once", async () => {
  const s = shop(slots(-5), { ok: true, code: "TEN", discount_type: "percent", value: 10, amount: 8 });
  assert.equal((await order({ slotId: "early", discountCode: "ten", shownTotal: 72 })).status, 200);
  assert.equal(paid(s), 7200);
});

test("a discount code reaches Stripe", async () => {
  const s = shop({}, { ok: true, code: "TEN", discount_type: "percent", value: 10, amount: 9 });
  assert.equal((await order({ discountCode: "ten", shownTotal: 81 })).status, 200);
  assert.equal(paid(s), 8100);
  assert.deepEqual([s.asked[0], s.asked[1].p_base, s.asked[1].p_qty], ["public_event_discount", 90, 2]);
});

// Next refuses to run a "use client" function on the server, which the stubs above would hide.
test("the checkout route calls no browser-only code", () => {
  const read = (path) => readFileSync(new URL(path, root), "utf8");
  const imported = [...read("app/api/checkout/route.js").matchAll(/from "@\/([^"]+)"/g)].map((m) => `${m[1]}.js`);
  assert.ok(imported.includes("lib/supabase/discounts.js"));
  const browserOnly = imported.filter((path) => existsSync(new URL(path, root)) && /^\s*["']use client["']/.test(read(path)));
  assert.deepEqual(browserOnly, []);
});
