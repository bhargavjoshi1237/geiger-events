import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";

import { harnessPath, openDoor } from "./door_harness.js";

// A sale at the door through the real route, the real prices and the real SQL. Only Stripe, email and the seat map are stand-ins.
const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const after=(fn)=>{globalThis.__door.later.push(fn);};"),
  "@/lib/checkout/complete": js("export const sendNewOrderTickets=async(m)=>{globalThis.__door.tickets.push(m);};"),
  "@/lib/checkout/fulfill": js("export const fulfillPayment=(name,id)=>globalThis.__door.fulfill(id);"),
  "@/lib/events/sale_event": js("export const getSaleEvent=(id)=>globalThis.__door.event(id);"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'http://events.test';"),
  "@/lib/messaging/public": js("export const callerKey=()=>'1.2.3.4';export const allowHit=async()=>globalThis.__door.allowed;"),
  "@/lib/notifications/server": js("export const notifyTicketSold=async()=>{};"),
  "@/lib/orders/invoices": js("export const sendAutomaticInvoice=async(id)=>{globalThis.__door.invoices.push(id);};"),
  "@/lib/pay/server": js(
    "export const saleChannel=async()=>globalThis.__door.channel;export const channelForSession=async()=>({kind:'connected'});export const channelParam=()=>'acct';" +
      "export const stripeForChannel=()=>({stripe:globalThis.__door.stripe,options:{}});" +
      "export const pay={checkout:{create:async(input)=>{globalThis.__door.created.push(input);return{sessionId:'cs_test_door0001',url:'https://checkout.test/1'};}}};",
  ),
  "@/lib/sourcing/server": js("export const UUID_RE=/^[0-9a-f-]{36}$/i;export const json=(b,status=200)=>Response.json(b,{status});"),
  "@/lib/stripe/server": js("export const isStripeConfigured=()=>true;export const isDemoConfigured=()=>false;export const getDemoStripe=()=>null;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__door.sb;"),
  "@/lib/supabase/held_inventory": js("export const mapSections=async()=>[];export const soldSeatRows=async()=>[];"),
  "@/lib/visits/limit_key": js("export const limitKey=()=>'door:test';"),
};
// orders.js brings the browser's database client with it; the route hands it the server's.
const browser = {
  "./client": js("export const createClient=()=>null;"),
  "./events": js("export const isSupabaseConfigured=()=>true;"),
  "./seating": js("export const releaseOrderSeats=async()=>{};"),
  "./expo": js("export const releaseOrderBooths=async()=>{};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (Object.hasOwn(browser, specifier) && context.parentURL?.endsWith("/lib/supabase/orders.js")) return { url: browser[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    if (specifier.startsWith("./") && !/\.\w+$/.test(specifier) && !context.parentURL?.includes("/node_modules/")) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
const TAX = { inclusive: false, taxNumber: "", rates: [{ id: "v", name: "VAT", percent: 20, tickets: true, addons: true }] };
const SETTINGS = { doorSales: { enabled: true, methods: { comp: false } }, kiosk: { enabled: true, actions: { buy: true } } };
let h;
let POST;
let door;

// The few calls the route makes on the database client, answered by the test database.
function client() {
  const rpc = async (name, args) => {
    const keys = Object.keys(args);
    const call = `events.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    const table = name === "buy_ticket";
    const rows = await h.as("service", table ? `select * from ${call}` : `select ${call} as out`, Object.values(args));
    if (rows.error) return { data: null, error: { message: rows.error } };
    return { data: table ? rows : rows[0].out, error: null };
  };
  const from = (name) => {
    let columns = "*";
    const where = [];
    const query = {
      select: (list) => ((columns = list), query),
      eq: (column, value) => (where.push([column === "metadata->door->>sale" ? "metadata -> 'door' ->> 'sale'" : column, value]), query),
      limit: () => query,
      maybeSingle: async () => {
        // The moment two copies of one request both find nothing.
        if (door.blind > 0) {
          door.blind -= 1;
          return { data: null, error: null };
        }
        const { rows } = await h.db.query(`select ${columns} from events.${name} where ${where.map(([column], i) => `${column} = $${i + 1}`).join(" and ")} limit 1`, where.map(([, value]) => value));
        return { data: rows[0] ?? null, error: null };
      },
    };
    return query;
  };
  return { rpc, from };
}

before(async () => {
  if (!harnessPath) return;
  h = await openDoor();
  globalThis.__door = {};
  ({ POST } = await import("../../app/door/sale/route.js"));
});
after(async () => {
  await h?.db.close();
});
beforeEach(async () => {
  if (!harnessPath) return;
  await h.settings(SETTINGS);
  door = globalThis.__door = {
    allowed: true, blind: 0, later: [], created: [], tickets: [], invoices: [], fulfilled: [],
    channel: { channel: { kind: "connected", organizationId: "org" } },
    session: null,
    sb: client(),
    stripe: { checkout: { sessions: { retrieve: async () => door.session, expire: async () => ({ ...door.session, status: "expired" }) } } },
    event: async (id) => {
      const e = await h.one("select id, project_id, name, status, capacity, sold, metadata from events.events where id = $1", [id]);
      return e ? { id: e.id, projectId: e.project_id, name: e.name, status: e.status, capacity: e.capacity, sold: e.sold, ...e.metadata } : null;
    },
    fulfill: async (id) => {
      door.fulfilled.push(id);
      await h.order({ event_id: door.session.metadata.eventId, stripe_session_id: id, ticket_name: "Adult", quantity: 2, total: 109.2 });
      return { ok: true };
    },
  };
});

const fair = (over = {}) =>
  h.event({ name: "Fair", metadata: { tickets: [{ id: "adult", name: "Adult", price: 45.5, qty: 5 }], payments: { currency: "gbp" }, tax: TAX, checkinDoorKiosk: { doorSales: true, kiosk: true }, ...over } });
const seller = () => h.role("staff", { canSell: true });
const send = async (body) => {
  const res = await POST(new Request("http://events.test/door/sale", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const sell = (eventId, code, more = {}) => send({ action: "sell", eventId, code, saleId: randomUUID(), ticketId: "adult", quantity: 2, method: "cash", ...more });
const orders = async (eventId) => (await h.db.query("select id, buyer_name, buyer_email, quantity, total, metadata, stripe_session_id from events.event_orders where event_id = $1", [eventId])).rows;
const soldCount = async (eventId) => Number((await h.one("select metadata #>> '{ticketSold,adult}' as n from events.events where id = $1", [eventId])).n || 0);

test("only a live code of this project that may sell can sell", sql, async () => {
  const event = await fair();
  const live = await seller();
  const revoked = await seller();
  await h.db.query("update events.checkin_staff_roles set active = false where access_code = $1", [revoked]);
  const theirs = "1888888888";
  await h.db.query("insert into events.checkin_staff_roles (project_id, name, type, permissions, access_code, active) values ($1, 'Theirs', 'staff', '{\"canSell\": true}', $2, true)", [h.OTHER_PROJECT, theirs]);
  for (const [label, code] of [["wrong", `${live}0`], ["scan only", await h.role("staff")], ["badge desk", await h.role("issue")], ["revoked", revoked], ["another project's", theirs]]) {
    const res = await sell(event, code);
    assert.deepEqual([res.ok, res.status], [false, 403], `${label} code`);
  }
  assert.equal((await sell(event, "")).status, 400);
  assert.deepEqual(await orders(event), []);
});

test("both switches have to be on", sql, async () => {
  const code = await seller();
  const off = await sell(await fair({ checkinDoorKiosk: { doorSales: false } }), code);
  assert.deepEqual([off.status, off.closed], [409, true]);
  await h.settings({ ...SETTINGS, doorSales: { enabled: false } });
  const event = await fair();
  assert.equal((await sell(event, code)).status, 409);
  assert.deepEqual(await orders(event), []);
});

test("cash is recorded as cash at the event's own price, and the same sale sent twice is one order", sql, async () => {
  const event = await fair();
  const code = await seller();
  const saleId = randomUUID();
  const first = await sell(event, code, { saleId, name: "Ana", email: "Ana@Example.test", total: 109.2, price: 1 });
  assert.deepEqual([first.ok, first.state, first.total, first.quantity], [true, "sold", 109.2, 2], first.error);
  const again = await sell(event, code, { saleId, name: "Ana", email: "Ana@Example.test", total: 109.2 });
  assert.equal(again.orderId, first.orderId);
  const [order, ...others] = await orders(event);
  assert.equal(others.length, 0);
  assert.deepEqual([order.buyer_email, Number(order.total), order.stripe_session_id], ["ana@example.test", 109.2, null]);
  assert.deepEqual(order.metadata.door, { method: "cash", staff: "staff role", sale: saleId });
  assert.deepEqual([order.metadata.currency, order.metadata.tax.amount, order.metadata.tierId], ["gbp", 18.2, "adult"]);
  assert.equal(await soldCount(event), 2, "taken from the stock once");
  for (const job of door.later) await job();
  assert.deepEqual(door.tickets.map((m) => m.to), ["ana@example.test"], "one ticket email");
});

test("two copies of a sale in the same moment are still one order", sql, async () => {
  const event = await fair();
  const code = await seller();
  const saleId = randomUUID();
  const first = await sell(event, code, { saleId });
  door.blind = 1;
  const second = await sell(event, code, { saleId });
  assert.deepEqual([second.ok, second.orderId], [true, first.orderId], second.error);
  assert.equal((await orders(event)).length, 1);
  assert.equal(await soldCount(event), 2);
});

test("a stale total, a switched-off way to pay and tickets that ran out book nothing", sql, async () => {
  const event = await fair();
  const code = await seller();
  const stale = await sell(event, code, { total: 91 });
  assert.deepEqual([stale.status, stale.stale], [409, true]);
  assert.equal((await sell(event, code, { method: "comp" })).status, 400);
  const many = await sell(event, code, { quantity: 6 });
  assert.deepEqual([many.status, many.stale], [409, true]);
  assert.equal((await sell(event, code, { ticketId: "gone" })).status, 409);
  assert.equal((await sell(event, code, { saleId: "1" })).status, 400);
  door.allowed = false;
  assert.equal((await sell(event, code)).status, 429);
  assert.deepEqual(await orders(event), []);
});

test("a blocked email can't buy, and free of charge is written down as that", sql, async () => {
  const event = await fair();
  const code = await seller();
  await h.db.query("insert into events.contacts (project_id, name, email, blocked) values ($1, 'No', 'no@example.test', true)", [h.PROJECT]);
  assert.match((await sell(event, code, { email: "NO@example.test" })).error, /blocked/);
  await h.settings({ ...SETTINGS, doorSales: { enabled: true, methods: { comp: true } } });
  const gift = await sell(event, code, { method: "comp" });
  assert.deepEqual([gift.ok, gift.total], [true, 0], gift.error);
  const [order] = await orders(event);
  assert.deepEqual([Number(order.total), order.buyer_name, order.metadata.door.method], [0, "Walk-in", "comp"]);
});

test("a card payment is charged at the server's price and booked only once Stripe says it is paid", sql, async () => {
  const event = await fair();
  const code = await seller();
  const res = await sell(event, code, { method: "online", name: "Ana", email: "ana@example.test", total: 109.2 });
  assert.deepEqual([res.ok, res.state, res.sessionId], [true, "waiting", "cs_test_door0001"], res.error);
  const [asked] = door.created;
  assert.equal(asked.organizationId, "org", "the organiser's own account");
  assert.equal(asked.currency, "gbp");
  assert.equal(asked.lineItems.reduce((n, i) => n + i.amount * i.quantity, 0), 10920);
  assert.deepEqual(await orders(event), [], "nothing is booked yet");

  const look = (action = "status", eventId = event) => send({ action, eventId, code, sessionId: res.sessionId });
  door.session = { status: "open", payment_status: "unpaid", metadata: { eventId: event } };
  assert.equal((await look()).state, "waiting");
  assert.equal((await look("status", await fair())).status, 404, "a payment for another event isn't shown");
  assert.equal((await look("cancel")).state, "cancelled");
  door.session = { status: "complete", payment_status: "unpaid", metadata: { eventId: event } };
  assert.equal((await look()).state, "processing");
  assert.deepEqual(door.fulfilled, []);

  door.session = { status: "complete", payment_status: "paid", metadata: { eventId: event } };
  // A payment that started is seen through, even when door sales were switched off since.
  await h.settings({});
  const paid = await look();
  assert.deepEqual([paid.state, paid.total], ["sold", 109.2]);
  assert.equal((await look()).orderId, paid.orderId);
  assert.deepEqual(door.fulfilled, ["cs_test_door0001"]);
});

test("an event without a connected account says so instead of taking a card", sql, async () => {
  const event = await fair();
  door.channel = { error: "This organiser hasn't connected Stripe." };
  const code = await seller();
  const res = await sell(event, code, { method: "online", email: "ana@example.test" });
  assert.deepEqual([res.status, res.error], [409, "This organiser hasn't connected Stripe."]);
  const menu = await send({ action: "menu", eventId: event, code });
  assert.deepEqual([menu.methods.map((m) => m.value), menu.cardNote], [["cash", "card"], "This organiser hasn't connected Stripe."]);
  assert.equal(menu.tickets[0].totals["0"][1].total, 109.2);
});

test("a kiosk only takes cards, and only while Kiosk Mode is on", sql, async () => {
  const event = await fair();
  const code = await h.role("kiosk");
  const buyer = { name: "Ana", email: "ana@example.test" };
  assert.equal((await sell(event, code, buyer)).status, 400, "no cash");
  assert.equal((await sell(event, code, { method: "online", name: "Ana" })).status, 400, "the ticket needs somewhere to go");
  assert.equal((await sell(event, code, { method: "online", ...buyer })).state, "waiting");
  await h.settings({ ...SETTINGS, kiosk: { enabled: false, actions: { buy: true } } });
  assert.deepEqual([(await sell(event, code, { method: "online", ...buyer })).closed, door.created.length], [true, 1]);
  assert.deepEqual(await orders(event), []);
});
