import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Buying a season ticket with the outside world stubbed: what Stripe is asked for, what gets booked, and what goes back.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/client": js("export const sendSuiteEmail=async(m)=>{globalThis.__s.emails.push(m);return {ok:true};};"),
  "@/lib/events/page_access/blocked": js("export const anyBlocked=async(p,e)=>e.includes(globalThis.__s.blocked);"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async(id)=>globalThis.__s.events.find((e)=>e.id===id)||null;"),
  "@/lib/net/public_limit": js("export const underLimit=async()=>true;"),
  "@/lib/notifications/server": js("export const notifyTicketSold=async(m)=>{globalThis.__s.told.push(m);};"),
  "@/lib/orders/buyer_limit": js("export const buyerLimitProblem=async(e)=>globalThis.__s.limit?.[e.id]||'';"),
  "@/lib/pay/open_checkout": js("export const openCheckout=async(c)=>{globalThis.__s.checkout=c;return 'https://pay.test';};"),
  "@/lib/pay/return_payment": js("export const returnPayment=async(...a)=>{globalThis.__s.returned.push(a);};"),
  "@/lib/pay/server": js("export const saleChannel=async()=>globalThis.__s.channel;"),
  "@/lib/seating/lone_seats": js("export const checkLoneSeats=async()=>null;"),
  "@/lib/stripe/fulfill-checkout": js("export const storePaymentSnapshot=async(...a)=>{globalThis.__s.snapshots.push(a);return globalThis.__s.snapshotSaved;};"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__s.db;"),
  "@/lib/supabase/held_inventory": js("export const heldSeats=async(id)=>globalThis.__s.held[id]??globalThis.__s.held.all;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    // The app's own code leaves out ".js" on relative imports.
    if (specifier === "./season") return next("./season.js", context);
    return next(specifier, context);
  },
});
const { buySeason, publicSeason, quoteSeason, settleSeason } = await import("./server.js");

const seat = (n) => ({ seatId: `s${n}`, sectionId: "a", rowLabel: "1", seatMapId: "map", kind: "standard", active: true, standing: false });
const game = (id, over = {}) => ({
  id, projectId: "p1", name: `Game ${id}`, date: `2099-0${id}-01`, time: "19:00", timezone: "UTC", status: "On Sale", payments: { currency: "usd" }, capacity: 0,
  tickets: [{ id: "std", name: "Standard", price: 50, qty: 100 }], seating: { seatMapId: "map", sectionTiers: { a: "std" } }, ...over,
});
const OFFER = { id: "season1", project_id: "p1", name: "All games", description: "", event_ids: ["1", "2", "3"], percent: 20, max_seats: 4, status: "On sale", opens_at: null, closes_at: null };

function world(over = {}) {
  const s = {
    emails: [], told: [], returned: [], snapshots: [], snapshotSaved: true, calls: [], row: null, blocked: "", booking: "booked",
    offer: OFFER, events: [game("1"), game("2"), game("3")], held: { all: [seat(1), seat(2)] }, channel: { channel: { kind: "connected", stripeAccount: "acct" } }, rejected: [],
    ...over,
  };
  const reply = (table, q) => {
    if (table === "season_tickets") return s.offer;
    if (table === "event_seat_levels") return [];
    if (table === "seat_map_sections") return [{ id: "pit" }];
    if (table === "seats") return [{ row_label: "1", seat_label: "4", section: { name: "A" } }];
    if (table === "event_orders") return s.events.map((e, i) => ({ id: `o${i}`, event_id: e.id, quantity: 2, stripe_session_id: i ? null : "cs_1", event: { name: e.name, event_date: e.date } }));
    if (q.insert) s.row = { id: "so1", status: "Awaiting payment", season: { name: "All games" }, ...q.insert };
    if (q.update) Object.assign(s.row, q.update);
    return s.row;
  };
  s.db = {
    rpc: async (name, args) => {
      s.calls.push([name, args]);
      if (name === "hold_season_seats") return { data: { held: args.p_seats, rejected: s.rejected, expiresAt: "2099-01-01" }, error: null };
      return { data: name === "book_season_order" ? s.booking : null, error: null };
    },
    from: (table) => {
      const q = {};
      const chain = new Proxy({}, {
        get: (_t, key) => {
          if (key === "then") return (ok, no) => Promise.resolve({ data: reply(table, q), error: null }).then(ok, no);
          return (value) => {
            if (key === "insert" || key === "update") q[key] = value;
            return chain;
          };
        },
      });
      return chain;
    },
  };
  globalThis.__s = s;
  return s;
}
const buy = (over = {}) => buySeason("season1", { token: "tok", name: "Ana", email: "Ana@Example.test", shownTotal: 240, returnUrl: "https://geiger.studio/events/e/season/season1", ...over });
const settle = (session = {}) =>
  settleSeason({ id: "cs_1", payment_intent: "pi_1", metadata: { seasonOrderId: "so1" }, ...session }, { channel: { kind: "connected", stripeAccount: "acct" }, confirm: async () => true, base: "https://geiger.studio/events" });

test("two seats at three events cost six tickets less the percentage, in one payment", async () => {
  const s = world();
  const quote = await quoteSeason("season1", "tok");
  assert.deepEqual([quote.total, quote.saved, quote.events.map((e) => e.amount)], [240, 60, [80, 80, 80]]);
  assert.deepEqual(await buy(), { url: "https://pay.test" });
  assert.deepEqual(s.checkout.items, [{ name: "All games (2 seats, 3 events)", amount: 24000, quantity: 1 }]);
  assert.deepEqual(s.checkout.metadata, { kind: "season", seasonOrderId: "so1", eventId: "1" });
  assert.deepEqual([s.row.buyer_email, s.row.amount, s.row.plan.map((p) => [p.eventId, p.ticketId, p.price, p.quote.total])], ["ana@example.test", 240, [["1", "std", 40, 80], ["2", "std", 40, 80], ["3", "std", 40, 80]]]);
  assert.equal(s.calls.some(([name]) => name === "book_season_order"), false);
});

test("a purchase is refused before any money moves when something isn't right", async () => {
  const refused = async (over, ask = {}) => {
    const s = world(over);
    const res = await buy(ask);
    assert.equal(s.checkout, undefined);
    return res.error;
  };
  assert.match(await refused({}, { shownTotal: 200 }), /price has changed/);
  assert.match(await refused({ blocked: "ana@example.test" }), /can't buy/);
  assert.match(await refused({ limit: { 2: "Too many." } }), /Game 2: Too many/);
  assert.match(await refused({ held: { all: [seat(1), seat(2)], 3: [seat(1)] } }), /ran out/);
  assert.match(await refused({ rejected: ["s1"] }), /just took/);
  assert.match(await refused({ held: { all: [1, 2, 3, 4, 5].map(seat) } }), /up to 4 seats/);
  assert.match(await refused({ offer: { ...OFFER, status: "Closed" } }), /no longer/);
  assert.match(await refused({ events: [game("1"), game("2", { tickets: [{ id: "std", name: "Standard", price: 50, qty: 1 }] }), game("3")] }), /Game 2 doesn't have enough/);
  assert.match(await refused({}, { email: "nope" }), /valid email/);
});

test("the price on the page is a seat's, not a standing place's", async () => {
  const pit = { tickets: [{ id: "std", name: "Standard", price: 50, qty: 100 }, { id: "stand", name: "Standing", price: 5, qty: 100 }], seating: { seatMapId: "map", sectionTiers: { a: "std", pit: "stand" } } };
  world({ events: ["1", "2", "3"].map((id) => game(id, pit)) });
  assert.deepEqual((await publicSeason("season1")).map.tickets.map((t) => t.price), [120]);
});

test("events that belong to another organiser are never sold, and a draft isn't shown", async () => {
  world({ events: [game("1"), game("2"), game("3", { projectId: "p2" })] });
  assert.deepEqual((await publicSeason("season1")).events.map((e) => e.id), ["1", "2"]);
  world({ offer: { ...OFFER, status: "Draft" } });
  assert.equal(await publicSeason("season1"), null);
});

test("once paid, every event is booked and one email carries every ticket; twice changes nothing", async () => {
  const s = world();
  await buy();
  assert.deepEqual(await settle(), { done: true });
  assert.deepEqual(s.calls.at(-1), ["book_season_order", { p_order: "so1", p_session: "cs_1", p_intent: "pi_1" }]);
  assert.equal(s.snapshots[0][0], "o0");
  assert.equal(s.emails.length, 1);
  assert.equal(s.emails[0].html.match(/\/qr"/g).length, 3);
  s.booking = "already";
  assert.deepEqual(await settle(), { done: true });
  assert.equal(new Set(s.emails.map((m) => m.idempotencyKey)).size, 1);
  assert.equal(s.returned.length, 0);
  // Without the saved payment nothing could be refunded later, so Stripe has to send the notice again.
  s.snapshotSaved = false;
  await assert.rejects(settle(), /Save season payment/);
});

test("when a seat is lost at one event, the whole payment goes back", async () => {
  const s = world({ booking: "taken" });
  await buy();
  assert.deepEqual(await settle(), { returned: true });
  assert.equal(s.returned[0][0], "pi_1");
  assert.equal(s.row.status, "Failed");
  assert.match(s.emails[0].subject, /wasn't booked/);
  assert.equal(s.told.length, 0);
});
