import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { register } from "node:module";

import { differences, files, MATE, openDb, OTHER_PROJECT, OUTSIDER, OWNER, PROJECT, shape } from "./everything_db_setup.mjs";

// Runs every events migration in an isolated PostgreSQL and sells, refunds, cancels and transfers tickets in it. Never connects to a real
// database. Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.
const LIVE = "20261231170000"; // the last file the live database has run
const AFTER_CODE = "20270102230000"; // from here on, files that go in once the new app version is live
const HELD_BACK = files.filter((name) => name.endsWith("_guest_emails.sql"));

// The app's own rules are written for Next: resolve its "@/" alias and extensionless imports.
const root = new URL("../", import.meta.url);
register(`data:text/javascript,${encodeURIComponent(`
  import { existsSync, statSync } from "node:fs";
  const file = (u) => existsSync(u) && statSync(u).isFile();
  export async function resolve(s, c, next) {
    const base = s.startsWith("@/") ? new URL(s.slice(2), ${JSON.stringify(root.href)}) : s.startsWith(".") && c.parentURL?.startsWith("file:") && !c.parentURL.includes("node_modules") ? new URL(s, c.parentURL) : null;
    const hit = base && [base.href, base.href + ".js", base.href + "/index.js"].find((h) => file(new URL(h)));
    return hit ? { url: hit, shortCircuit: true } : next(s, c);
  }`)}`);
assert.ok(existsSync(root) && statSync(root).isDirectory());
const { applySaleDefaults } = await import(new URL("lib/events/sale_defaults.js", root).href);
const { ticketRulesProblem } = await import(new URL("lib/events/ticket_rules.js", root).href);

let checks = 0;
const same = (got, want, message) => { assert.deepEqual(got, want, message); checks += 1; };
const yes = (value, message) => { assert.ok(value, message); checks += 1; };

// ---- Helpers over one database ------------------------------------------------------------------
let n = 0; // one count for the whole run, so no two payments or people share a key
function shop(h) {
  const event = async (metadata = {}, fields = {}) => {
    const row = { project_id: PROJECT, name: "Show", status: "On Sale", visibility: "Public", capacity: 0, event_date: "2099-05-01", event_time: "19:00", timezone: "Europe/London", created_by: OWNER, metadata: JSON.stringify(metadata), ...fields };
    const keys = Object.keys(row);
    return (await h.one(`insert into events.events (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(row))).id;
  };
  const buy = async (args, name = "buy_ticket") => {
    const row = await h.rpc("service", name, { p_name: "Ana", p_email: `ana${(n += 1)}@example.test`, p_ticket: "Standard", p_price: 20, p_qty: 1, p_addons: 0, p_meta: { tierId: args.p_tier_id }, ...args });
    assert.ok(!row.error, row.error);
    return row[0];
  };
  const key = () => `pay_${(n += 1)}`;
  const counts = async (id) => {
    const e = await h.one("select sold, revenue::float as revenue, metadata->'ticketSold' as tickets, metadata->'slotsSold' as slots from events.events where id = $1", [id]);
    return { sold: e.sold, revenue: e.revenue, tickets: e.tickets || {}, slots: e.slots || {} };
  };
  // What is counted as sold has to be what the open orders and the offers in the line hold.
  const balanced = async (id, label) => {
    const want = await h.one(`with held as (
        select t.ticket_id, t.qty from events.event_orders o cross join lateral events.order_tickets(o.metadata, o.quantity) t where o.event_id = $1 and o.stock_returned_at is null
        union all select ticket_id, quantity from events.waitlist_entries where event_id = $1 and state = 'offered')
      select coalesce(sum(qty), 0)::int as sold, coalesce((select jsonb_object_agg(x.ticket_id, x.q) from (select ticket_id, sum(qty) as q from held group by 1) x), '{}'::jsonb) as tickets from held`, [id]);
    const got = await counts(id);
    same(got.sold, want.sold, `${label}: places sold`);
    same(Object.fromEntries(Object.entries(got.tickets).filter(([, q]) => q > 0)), want.tickets, `${label}: places per ticket`);
  };
  // People in line, one ticket each. Returns how many of them can be offered a place now.
  const line = async (id, ticket, people) => {
    const entries = [];
    for (let i = 0; i < people; i += 1) entries.push((await h.rpc("service", "join_waitlist", { p_event_id: id, p_ticket_id: ticket, p_ticket_name: "Standard", p_quantity: 1, p_name: "Wim", p_email: `wim${(n += 1)}@example.test` }))[0].entry_id);
    return entries;
  };
  const due = async (id) => (await h.rows("select d as id from events.waitlist_due() d")).some((row) => row.id === id);
  const offer = async (entries) => {
    let made = 0;
    for (const entry of entries) if ((await h.rpc("service", "offer_waitlist_place", { p_entry_id: entry, p_until: "2099-01-01T00:00:00Z" }))[0].offer_waitlist_place) made += 1;
    return made;
  };
  const refund = (id, amount, ref) => h.rpc("service", "issue_order_refund", { p_order_id: id, p_amount: amount, p_stripe_refund_id: ref || key() });
  const restock = async (id) => (await h.rpc("service", "restock_order", { p_order_id: id, p_actor: "owner@example.test" }))[0].restock_order;
  const cancel = (id) => h.db.query("update events.event_orders set status = 'cancelled', cancelled_at = now() where id = $1", [id]);
  const closeAgain = async (id) => { await restock(id); await cancel(id); await restock(id); };
  return { event, buy, key, counts, balanced, line, due, offer, refund, restock, cancel, closeAgain };
}

const ticket = (fields = {}) => ({ id: "std", name: "Standard", price: 20, qty: 2, ...fields });
const waiting = { waitlistRules: { autoPromote: true } };

// ---- Selling --------------------------------------------------------------------------------------
async function selling(h) {
  const s = shop(h);
  const free = await s.event({ tickets: [ticket({ price: 0 })] });
  const one = await s.buy({ p_event_id: free, p_tier_id: "std", p_price: 0 });
  same([one.ok, one.sold, one.created], [true, 1, true], "a free order");

  const paid = await s.event({ tickets: [ticket({ qty: 5 })] });
  const key = s.key();
  const quote = { total: 36, unit: 18, record: { discount: { code: "TEN", amount: 4 } } };
  const args = { p_event_id: paid, p_tier_id: "std", p_qty: 2, p_stripe_session_id: key, p_meta: { tierId: "std", quote, clientRef: "ref-1" } };
  const first = await s.buy(args);
  const again = await s.buy(args);
  same([first.created, again.created, again.order_id], [true, false, first.order_id], "a paid order is booked once");
  const row = await h.one("select total::float as total, metadata from events.event_orders where id = $1", [first.order_id]);
  same([row.total, row.metadata.clientRef, row.metadata.discount?.code, "quote" in row.metadata], [36, "ref-1", "TEN", false], "the order records what was charged");
  same(await s.counts(paid), { sold: 2, revenue: 36, tickets: { std: 2 }, slots: {} }, "a paid order is counted once");

  const small = await s.event({ tickets: [ticket()] });
  yes((await s.buy({ p_event_id: small, p_tier_id: "std", p_qty: 2 })).ok, "the last places sell");
  same((await s.buy({ p_event_id: small, p_tier_id: "std" })).ok, false, "a sold-out ticket is refused");
  const room = await s.event({ tickets: [ticket({ qty: 0 })] }, { capacity: 1 });
  yes((await s.buy({ p_event_id: room, p_tier_id: "std" })).ok, "the last place of the event sells");
  same((await s.buy({ p_event_id: room, p_tier_id: "std" })).ok, false, "a full event is refused");

  // Chairs of two kinds in one order, held first.
  const map = (await h.one("insert into events.seat_maps (project_id, name) values ($1, 'Hall') returning id", [PROJECT])).id;
  const section = (await h.one("insert into events.seat_map_sections (seat_map_id, name) values ($1, 'A') returning id", [map])).id;
  const seats = [];
  for (const label of ["1", "2", "3"]) seats.push((await h.one("insert into events.seats (seat_map_id, section_id, row_label, seat_label) values ($1, $2, 'A', $3) returning id", [map, section, label])).id);
  const seated = await s.event({ tickets: [ticket(), ticket({ id: "vip", name: "VIP", price: 50 })], seating: { seatMapId: map } });
  const held = (await h.rpc(null, "hold_seats", { p_event_id: seated, p_seat_ids: seats, p_token: "mine", p_minutes: 10 }))[0];
  same([held.ok, held.held.length], [true, 3], "a visitor can hold chairs");
  const lines = [{ ticketId: "std", name: "Standard", qty: 2, price: 20, seatIds: seats.slice(0, 2) }, { ticketId: "vip", name: "VIP", qty: 1, price: 50, seatIds: [seats[2]] }];
  const mixed = { p_event_id: seated, p_ticket: "2 × Standard, 1 × VIP", p_price: 30, p_meta: { lines, quote: { total: 90, unit: 30, record: {} } }, p_seat_ids: seats, p_qty: undefined };
  delete mixed.p_qty;
  const seatBuy = async (token) => (await h.rpc("service", "buy_seats", { p_name: "Ana", p_email: "ana@example.test", p_seat_token: token, ...mixed }))[0];
  same((await seatBuy("other")).ok, false, "somebody else's held chairs can't be bought");
  const chairs = await seatBuy("mine");
  same([chairs.ok, (await s.counts(seated)).tickets], [true, { std: 2, vip: 1 }], "an order with two kinds of chair");
  same((await h.one("select count(*)::int as n from events.seat_assignments where order_id = $1 and released_at is null", [chairs.order_id])).n, 3, "every chair belongs to the order");

  // Moving to another chair, then a refund: what goes back is what the order holds by then.
  const spare = (await h.one("insert into events.seats (seat_map_id, section_id, row_label, seat_label) values ($1, $2, 'B', '1') returning id", [map, section])).id;
  const own = (await h.one("select id from events.seat_assignments where order_id = $1 and seat_id = $2", [chairs.order_id, seats[0]])).id;
  const change = (await h.one(`insert into events.seat_changes (order_id, event_id, project_id, currency, session_token, amount, summary, requested_by, moves, seen, after) values ($1, $2, $3, 'usd', 'tok', 30, 'Moved', 'ana@example.test', $4, $5, $6) returning id`, [
    chairs.order_id, seated, PROJECT, JSON.stringify([{ assignmentId: own, fromSeat: seats[0], toSeat: spare, ticketId: "vip", paid: 50 }]),
    JSON.stringify((await h.one("select jsonb_build_object('total', total, 'lines', metadata->'lines', 'tierId', metadata->'tierId') as seen from events.event_orders where id = $1", [chairs.order_id])).seen),
    JSON.stringify({ ticketName: "1 × Standard, 2 × VIP", ticketPrice: 40, metadata: { lines: [{ ticketId: "std", name: "Standard", qty: 1, price: 20, unit: 20 }, { ticketId: "vip", name: "VIP", qty: 2, price: 50, unit: 50 }] } }),
  ])).id;
  same((await h.rpc("service", "apply_seat_change", { p_change: change, p_intent: "pi_move", p_channel: "connected", p_account: "acct_1" }))[0].apply_seat_change, "done", "a seat change goes through");
  await s.balanced(seated, "after a seat change");
  const total = (await h.one("select total::float as total from events.event_orders where id = $1", [chairs.order_id])).total;
  await s.refund(chairs.order_id, total);
  await s.closeAgain(chairs.order_id);
  same((await s.counts(seated)).tickets, { std: 0, vip: 0 }, "a refund after a seat change gives back each ticket once");
  same((await h.one("select count(*)::int as n from events.seat_assignments where order_id = $1 and released_at is null", [chairs.order_id])).n, 0, "and lets its chairs go");

  // A payment taken by another provider: same key rules, and its refund is recorded once.
  const order = await s.buy({ p_event_id: paid, p_tier_id: "std", p_stripe_session_id: s.key(), p_stripe_payment_intent_id: "CAPTURE-1", p_meta: { tierId: "std", quote: { total: 20, unit: 20, record: {} } } });
  await h.db.query(`update events.event_orders set stripe_payment_details = '{"channel":"paypal"}' where id = $1`, [order.order_id]);
  const ref = s.key();
  const back = [await s.refund(order.order_id, 20, ref), await s.refund(order.order_id, 20, ref)];
  same(back.map((r) => [r[0].ok, r[0].refund_id]), [[true, back[0][0].refund_id], [true, back[0][0].refund_id]], "another provider's refund is recorded once");
  same((await s.counts(paid)).tickets, { std: 2 }, "and gives the place back once");
}

// ---- The project's ticket rules, from the settings screens to the answer a buyer gets ---------------
async function saleRules(h) {
  const s = shop(h);
  const type = async (config) => (await h.one("insert into events.ticketing_records (project_id, module, name, config) values ($1, 'ticket_type', 'Standard', $2) returning id", [PROJECT, JSON.stringify(config)])).id;
  const problem = async (config, qty, now) => {
    const id = await s.event({ tickets: [ticket({ qty: 50, ticketTypeId: await type(config) })] });
    const rules = (await h.rpc("service", "sale_rules", { p_event_id: id }))[0].sale_rules;
    const row = await h.one("select metadata from events.events where id = $1", [id]);
    const event = applySaleDefaults({ id, projectId: PROJECT, date: "2099-05-01", time: "19:00", timezone: "Europe/London", tickets: row.metadata.tickets, ticketRules: {} }, rules);
    return Boolean(ticketRulesProblem(event, [{ ticketId: "std", qty }], new Date(now)));
  };
  const dates = { sales: { mode: "window", startAt: "2030-01-10T09:00", endAt: "2030-02-01T09:00" } };
  same(await problem(dates, 1, "2030-01-01T09:00:00Z"), true, "a ticket isn't sold before its first day");
  same(await problem(dates, 1, "2030-01-15T09:00:00Z"), false, "it is while the window is open");
  same(await problem(dates, 1, "2030-02-02T09:00:00Z"), true, "and not after the last day");
  same(await problem({ minPerOrder: 2, maxPerOrder: 4 }, 1, "2030-01-01T09:00:00Z"), true, "fewer than the minimum is refused");
  same(await problem({ minPerOrder: 2, maxPerOrder: 4 }, 5, "2030-01-01T09:00:00Z"), true, "more than the maximum is refused");
  same(await problem({ minPerOrder: 2, maxPerOrder: 4 }, 3, "2030-01-01T09:00:00Z"), false, "a number in between is fine");

  // The project's early bird reaches an event that decided nothing itself, and a member's price is what gets recorded.
  await h.db.query(`insert into events.ticketing_settings (project_id, module, config) values ($1, 'earlybird', '{"enabled": true, "defaultPercent": 25, "defaultCutoffDays": 7}')`, [PROJECT]);
  const early = await s.event({ tickets: [ticket({ qty: 50 })] });
  const rules = (await h.rpc("service", "sale_rules", { p_event_id: early }))[0].sale_rules;
  const withRules = applySaleDefaults({ id: early, projectId: PROJECT, date: "2099-05-01", time: "19:00", timezone: "Europe/London", tickets: [ticket()], ticketRules: {} }, rules);
  same([withRules.ticketRules.earlybird, withRules.earlybird.percent], [true, 25], "the project's early bird counts");
  await h.db.query("delete from events.ticketing_settings where project_id = $1 and module = 'earlybird'", [PROJECT]);
  // Payments opened before quotes existed are still priced by the database.
  const own = await s.event({ tickets: [ticket({ qty: 50 })], ticketRules: { earlybird: true }, earlybird: { mode: "percent", percent: 25, endAt: "2098-01-01T00:00:00Z" } });
  const old = await s.buy({ p_event_id: own, p_tier_id: "std" });
  same((await h.one("select total::float as total from events.event_orders where id = $1", [old.order_id])).total, 15, "an early bird price without a quote");
  const member = await s.buy({ p_event_id: own, p_tier_id: "std", p_meta: { tierId: "std", quote: { total: 12, unit: 12, record: { member: { plan: "Gold", percent: 40, amount: 8 } } } } });
  const saved = await h.one("select total::float as total, metadata from events.event_orders where id = $1", [member.order_id]);
  same([saved.total, saved.metadata.member?.plan], [12, "Gold"], "a member's price is recorded as charged");
}

// ---- Every road that frees a place, each counted once and offered to the line once --------------------
async function freedOnce(h) {
  const s = shop(h);
  // `sell` books every place; `free` closes what was sold, twice over; `places` is how many people in line should get one.
  const road = async (label, { meta = {}, sell, free, places, tickets = [ticket()] }) => {
    const id = await s.event({ tickets, ...waiting, ...meta });
    const sold = await sell(id);
    await s.balanced(id, `${label}, sold`);
    same((await s.counts(id)).tickets.std, 2, `${label}: every place is sold`);
    const people = await s.line(id, "std", places + 1);
    same(await s.due(id), false, `${label}: nobody is offered a place while it is sold`);
    await free(sold, id);
    await s.balanced(id, `${label}, freed`);
    same(await s.due(id), places > 0, `${label}: the line is woken`);
    same(await s.offer(people), places, `${label}: exactly the freed places are offered`);
    await s.balanced(id, `${label}, offered`);
    same((await s.buy({ p_event_id: id, p_tier_id: "std" })).ok, false, `${label}: an offered place isn't sold to somebody else`);
  };
  const two = async (id) => (await s.buy({ p_event_id: id, p_tier_id: "std", p_qty: 2, p_stripe_session_id: s.key() })).order_id;

  await road("cancel", { places: 2, sell: two, free: async (o) => { await s.cancel(o); await s.closeAgain(o); } });
  await road("refund", { places: 2, sell: two, free: async (o) => { await s.refund(o, 40); await s.closeAgain(o); } });
  await road("part refund", { places: 0, sell: two, free: async (o) => { await s.refund(o, 15); same(await s.restock(o), 0, "a part refund gives no place back"); } });
  await road("part refund, then the rest", { places: 2, sell: two, free: async (o) => { await s.refund(o, 15); await s.refund(o, 25); await s.closeAgain(o); } });
  await road("refund that keeps the places", { places: 0, sell: two, free: async (o) => { await h.db.query("update events.event_orders set keep_places = true where id = $1", [o]); await s.refund(o, 40); } });
  await road("kept places, then a cancel", { places: 2, sell: two, free: async (o) => { await h.db.query("update events.event_orders set keep_places = true where id = $1", [o]); await s.refund(o, 40); await s.closeAgain(o); } });
  await road("deleted order", { places: 2, sell: two, free: (o) => h.db.query("delete from events.event_orders where id = $1", [o]) });
  await road("cancelled, then deleted", { places: 2, sell: two, free: async (o) => { await s.cancel(o); await h.db.query("delete from events.event_orders where id = $1", [o]); } });
  await road("reopened", { places: 0, sell: two, free: async (o) => { await s.cancel(o); await h.db.query("update events.event_orders set status = 'confirmed', cancelled_at = null where id = $1", [o]); } });
  await road("unpaid order", {
    places: 2,
    sell: async (id) => { const key = s.key(); await s.buy({ p_event_id: id, p_tier_id: "std", p_qty: 2, p_stripe_session_id: key }); return key; },
    free: async (key) => { for (const want of [1, 0]) same((await h.rpc("service", "cancel_unpaid_order", { p_stripe_session_id: key }))[0].cancel_unpaid_order, want, "an unpaid order is taken back once"); },
  });
  const group = async (id) => {
    const key = s.key();
    await s.buy({ p_event_id: id, p_tier_id: "std", p_qty: 2, p_stripe_session_id: key, p_attendees: [{ name: "Ana", email: "ana@example.test" }, { name: "Bo", email: "bo@example.test" }] });
    return { key, orders: (await h.rows("select id from events.event_orders where event_id = $1 order by created_at, id", [id])).map((row) => row.id) };
  };
  await road("one of a group", { places: 1, sell: group, free: ({ orders }) => s.closeAgain(orders[1]) });
  await road("an unpaid group", { places: 2, sell: group, free: async ({ key, orders }) => { await h.rpc("service", "cancel_unpaid_order", { p_stripe_session_id: key }); for (const o of orders) await s.closeAgain(o); } });
  await road("bundle", {
    places: 2, tickets: [ticket(), ticket({ id: "kid", name: "Kid", price: 5 })], meta: { bundles: [{ id: "fam", name: "Family", enabled: true, pricingMode: "fixed", price: 30, items: [{ ticketId: "std", qty: 2 }, { ticketId: "kid", qty: 1 }] }] },
    sell: async (id) => (await s.buy({ p_event_id: id, p_bundle_id: "fam", p_meta: {} })).order_id, free: (o) => s.closeAgain(o),
  });
  await road("time slot", {
    places: 2, meta: { slots: [{ id: "am", label: "Morning", capacity: 2 }] },
    sell: async (id) => (await s.buy({ p_event_id: id, p_tier_id: "std", p_qty: 2, p_slot_id: "am", p_meta: { tierId: "std", slot: { id: "am" } } })).order_id,
    free: async (o, id) => { same((await s.counts(id)).slots, { am: 2 }, "the slot is full"); await s.closeAgain(o); same((await s.counts(id)).slots, { am: 0 }, "the slot is free again"); },
  });
  await road("transfer, then a refund", {
    places: 2, sell: two,
    free: async (o, id) => {
      const transfer = (await h.one("insert into events.ticket_transfers (order_id, event_id, project_id, from_name, from_email, to_name, to_email, status) values ($1, $2, $3, 'Ana', 'ana@example.test', 'Bo', 'bo@example.test', 'Pending') returning id", [o, id, PROJECT])).id;
      const moved = (await h.rpc("service", "complete_transfer", { p_id: transfer, p_actor: "owner@example.test" }))[0];
      yes(moved.ok, `the transfer goes through: ${moved.reason}`);
      await s.balanced(id, "after a transfer");
      await s.refund(moved.new_order_id, 40);
      await s.closeAgain(moved.new_order_id);
    },
  });
  await road("replaced ticket code, then a cancel", {
    places: 2, sell: two, free: async (o) => s.closeAgain((await h.rpc("service", "reissue_ticket", { p_order: o, p_actor: "owner@example.test" }))[0].new_order_id),
  });

  // Somebody in line with a card on hold: nothing is taken until they are booked, and a failed charge gives the place back.
  const id = await s.event({ tickets: [ticket({ qty: 1 })], waitlistRules: { cardHolds: true, autoPromote: true } });
  const first = (await s.buy({ p_event_id: id, p_tier_id: "std" })).order_id;
  const [holder, next] = await s.line(id, "std", 2);
  const [intent, charge] = [s.key(), s.key()];
  await h.db.query("update events.waitlist_entries set state = 'held', pay_ref = $2, amount = 2000, hold_until = now() + interval '5 days' where id = $1", [holder, intent]);
  await s.balanced(id, "a held card takes no place");
  await s.cancel(first);
  await h.db.query("update events.waitlist_entries set state = 'taking', updated_at = now() where id = $1", [holder]);
  const book = (quote) => h.rpc("service", "book_waitlist_entry", { p_entry_id: holder, p_price: 20, p_key: charge, p_intent: intent, ...(quote ? { p_quote: quote } : {}) });
  const booked = [(await book({ total: 18, unit: 18, record: {} }))[0], (await book())[0]];
  same(booked.map((b) => [b.ok, b.order_id, b.created]), [[true, booked[0].order_id, true], [true, booked[0].order_id, false]], "a held card books one order");
  same((await h.one("select total::float as total from events.event_orders where id = $1", [booked[0].order_id])).total, 18, "at the price that was quoted");
  same(await s.offer([next]), 0, "the next person waits while the place is taken");
  await h.rpc("service", "cancel_unpaid_order", { p_stripe_session_id: charge });
  await s.closeAgain(booked[0].order_id);
  await s.balanced(id, "a hold that couldn't be charged");
  same(await s.offer([next]), 1, "the next person gets the place");
  await h.rpc("service", "end_waitlist_offer", { p_entry_id: next, p_state: "lapsed" });
  await h.rpc("service", "end_waitlist_offer", { p_entry_id: next, p_state: "lapsed" });
  same((await s.counts(id)).sold, 0, "an offer that runs out is given back once");
}

// ---- Free sign-ups, and the timer that wakes the waiting lists ------------------------------------------
async function signUps(h) {
  const s = shop(h);
  // Anything earlier parts left in line would wake it too.
  await h.db.exec("delete from events.registrations where status = 'Waitlisted'; delete from net.sent; update events_push.runtime set base_url = 'https://app.example.test/events', secret = 'test', paused = false");
  const woken = async () => { await h.db.exec("delete from net.sent; select events.waitlist_kick()"); return (await h.rows("select url from net.sent")).map((row) => row.url); };
  const RUN = ["https://app.example.test/events/api/internal/waitlist/run"];
  const id = await s.event({ rsvp: { enabled: true, waitlist: true }, ...waiting }, { capacity: 1 });
  const answer = (email, response = "yes", registration = null) => h.rpc("service", "save_rsvp", { p_event: id, p_response: response, p_name: "Ana", p_email: email, p_registration: registration });
  const a = (await answer("a@example.test"))[0].save_rsvp;
  const b = (await answer("b@example.test"))[0].save_rsvp;
  same([a.status, b.status], ["Confirmed", "Waitlisted"], "the second guest joins the line");
  same(await woken(), [], "a full event wakes nobody");
  same((await answer("a@example.test", "no", a.id))[0].save_rsvp.status, "Cancelled", "a guest can say no after all");
  same(await woken(), RUN, "a free place for a free sign-up wakes the app");
  const give = async () => (await h.rpc("service", "offer_rsvp_place", { p_registration: b.id, p_expires: "2099-01-01T00:00:00Z" }))[0].offer_rsvp_place;
  same([await give(), await give()], [true, false], "the place is offered once");
  same((await h.rpc("service", "save_rsvp", { p_event: id, p_response: "yes", p_name: "Bo", p_email: "b@example.test", p_registration: b.id }))[0].save_rsvp.status, "Confirmed", "and can be claimed");

  const sells = await s.event({ tickets: [ticket({ qty: 1 })], ...waiting });
  const order = (await s.buy({ p_event_id: sells, p_tier_id: "std" })).order_id;
  await s.line(sells, "std", 1);
  same(await woken(), [], "a sold-out ticket wakes nobody");
  await s.cancel(order);
  same(await woken(), RUN, "a freed ticket wakes the app");
  await h.db.exec("update events_push.runtime set paused = true");
}

// ---- Versions, people and privacy -------------------------------------------------------------------------
async function versions(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket({ qty: 9 })] });
  await h.as(OWNER, "update events.events set name = 'Show, renamed' where id = $1", [id]);
  await s.buy({ p_event_id: id, p_tier_id: "std", p_qty: 3 });
  const list = await h.rows("select id, number from events.event_versions where event_id = $1 order by number", [id]);
  yes(list.length >= 1, "saves are kept");
  const before = await s.counts(id);
  const seen = (await h.one("select md5(events.version_content(e)::text) as seen from events.events e where id = $1", [id])).seen;
  const [back] = await h.rpc(OWNER, "make_event_version_live", { p_version: list[0].id, p_seen: seen });
  yes(back.make_event_version_live?.row, JSON.stringify(back));
  same(back.make_event_version_live.row.name, "Show", "the older version is live");
  same(await s.counts(id), before, "going back to an older version keeps what was sold");
}

async function people(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket()] });
  const sale = (await s.buy({ p_event_id: id, p_tier_id: "std" })).order_id;
  const sees = async (who) => (await h.as(who, "select id from events.event_orders where id = $1", [sale])).length;
  same([await sees(OWNER), await sees(MATE), await sees(OUTSIDER)], [1, 1, 0], "the team sees an order and an outsider doesn't");
  await h.db.query("insert into events.project_members (project_id, user_id, email, status) values ($1, $2, 'mate@example.test', 'active') on conflict do nothing", [PROJECT, MATE]);
  await h.db.query("update events.project_members set status = 'suspended' where project_id = $1 and user_id = $2", [PROJECT, MATE]);
  same(await sees(MATE), 0, "a suspended teammate sees no orders");
  same((await h.as(MATE, "update events.events set name = 'Mine' where id = $1", [id])).changed ?? 0, 0, "and changes no event");
  yes((await h.rpc(MATE, "restock_order", { p_order_id: sale })).error, "and can't touch an order");
  yes((await h.as(MATE, "insert into events.events (project_id, name) values ($1, 'New')", [PROJECT])).error, "and creates nothing");
  await h.db.query("delete from events.project_members where project_id = $1 and user_id = $2", [PROJECT, MATE]);
}

// Tables a signed-out visitor may read rows from: public pages are built from these.
const PUBLIC_TABLES = ["conference_records", "event_wall", "organiser_profile", "venues"];
const PUBLIC_FUNCTIONS = `add_qa_participants board_publishes_event broadcast_message can_access_project chat_channel_member checkin_admit checkin_exit checkin_heartbeat checkin_search checkin_snapshot checkin_stats
  checkin_sync checkin_validate_code create_qa_thread dietary_public_config event_page_open floor_plan_public_comment floor_plan_public_get floor_plan_public_view follow_organiser hold_booths hold_seats issue_actor
  issue_allocations issue_entitlements issue_lookup issue_redeem issue_stats issue_undo link_ticket_answers nfc_point_config nfc_tap package_form_open public_affiliate_ref public_event public_event_access_code
  public_event_discount public_event_hall_map public_event_seat_map public_event_tickets public_series public_ticket_questions public_wall_events rbac_allows rbac_role_for_member release_booths release_seats
  require_open_page resolve_lines_discount rfp_public_decline rfp_public_get rfp_public_submit room_presence_touch save_ticket_answers shared_event_page sponsor_form_open staff_event submit_dietary_request`.split(/\s+/);

async function visitors(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket()], ...waiting });
  await s.buy({ p_event_id: id, p_tier_id: "std" });
  await s.line(id, "std", 1);
  const names = (await h.rows("select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'events' and c.relkind in ('r', 'v', 'm', 'p') order by 1")).map((row) => row.name);
  const readable = [];
  for (const name of names) {
    const found = await h.as(null, `select 1 from events.${name} limit 1`);
    if (!found.error && found.length) readable.push(name);
  }
  same(readable.filter((name) => !PUBLIC_TABLES.includes(name) && name !== "geiger_migrations"), [], "a visitor reads no private row");
  const open = await h.rows(`select distinct c.relname as name from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'events'::regnamespace and p.polcmd in ('r', '*')
    and p.polroles && array[0, 'anon'::regrole]::oid[] and has_table_privilege('anon', c.oid, 'select') order by 1`);
  same(open.map((row) => row.name), PUBLIC_TABLES, "only the public tables have a rule for visitors");
  const callable = await h.rows(`select distinct p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'events' and p.prosecdef and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('anon', p.oid, 'execute') order by 1`);
  same(callable.map((row) => row.name).filter((name) => !PUBLIC_FUNCTIONS.includes(name)), [], "a visitor can call only the public functions");
  const unguarded = await h.rows("select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'events' and c.relkind in ('r', 'p') and not c.relrowsecurity and c.relname <> 'geiger_migrations'");
  same(unguarded, [], "every table has row access rules");
  same((await h.rows("select count(*)::int as n from pg_proc where pronamespace = 'events'::regnamespace and proname = 'buy_ticket'"))[0].n, 1, "there is one way to sell a ticket");
}

// ---- Work that used to lean on the guest emails table --------------------------------------------------------
async function withoutTheMailQueue(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket({ qty: 9 })], rsvp: { enabled: true, requireApproval: true } });
  const order = await s.buy({ p_event_id: id, p_tier_id: "std", p_email: "gone@example.test", p_stripe_session_id: s.key() });
  const guest = (await h.rpc("service", "save_rsvp", { p_event: id, p_response: "yes", p_name: "Gone", p_email: "gone@example.test" }))[0].save_rsvp;
  same(guest.status, "Pending", "a guest asks for a place");
  const notice = async (kind) => (await h.one("select count(*)::int as n from events.notices where kind = $1 and event_id is not distinct from $2", [kind, kind === "low_stock" ? null : id])).n;
  same(await notice("approval"), 1, "the team is told about the request");
  await h.db.query("update events.registrations set status = 'Confirmed', approved_at = now() where id = $1", [guest.id]);
  const filed = (await h.rpc("service", "register", { p_event_id: id, p_name: "Gone", p_email: "gone@example.test", p_enforce_capacity: false }));
  same([filed[0].id, filed[0].status], [guest.id, "Confirmed"], "their order completes the sign-up they had");

  const member = (await h.one("insert into events.portal_members (email, name) values ('gone@example.test', 'Gone') on conflict (lower(email)) do update set name = excluded.name returning id")).id;
  const thread = (await h.one("insert into events.portal_threads (project_id, event_id, member_id, member_email, member_name, subject) values ($1, $2, $3, 'gone@example.test', 'Gone', 'Parking') returning id", [PROJECT, id, member])).id;
  await h.db.query("insert into events.portal_thread_messages (thread_id, sender, body) values ($1, 'member', 'Where do I park?')", [thread]);
  await h.db.query("insert into events.portal_thread_messages (thread_id, sender, body) values ($1, 'organiser', 'Behind the hall.')", [thread]);
  same([await notice("guest_message"), await notice("team_reply")], [1, 1], "messages are announced both ways");
  yes((await h.rpc("service", "claim_notices")).length >= 2, "and can be sent");

  await s.refund(order.order_id, 5);
  await s.cancel(order.order_id);
  const unpaid = s.key();
  await s.buy({ p_event_id: id, p_tier_id: "std", p_email: "gone@example.test", p_stripe_session_id: unpaid });
  same((await h.rpc("service", "cancel_unpaid_order", { p_stripe_session_id: unpaid }))[0].cancel_unpaid_order, 1, "an unpaid order is taken back");

  for (const type of ["Export", "Erasure"]) {
    const request = (await h.one("insert into events.data_requests (project_id, email, type) values ($1, 'gone@example.test', $2) returning id", [PROJECT, type])).id;
    const done = (await h.rpc(OWNER, type === "Export" ? "export_person" : "erase_person", { p_request: request }));
    yes(!done.error && Object.keys(done[0]).length, `${type}: ${done.error}`);
  }
  same((await h.one("select count(*)::int as n from events.event_orders where event_id = $1 and buyer_email <> ''", [id])).n, 0, "an erased guest's name leaves their orders");
  await h.rpc("service", "guest_email_context", { p_event_ids: [id], p_emails: ["gone@example.test"] }).then((found) => yes(!found.error, found.error));
}

async function theMailQueue(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket({ qty: 9 })] });
  const key = s.key();
  await s.buy({ p_event_id: id, p_tier_id: "std", p_email: "una@example.test", p_stripe_session_id: key });
  const other = await s.buy({ p_event_id: id, p_tier_id: "std", p_email: "cas@example.test" });
  await h.rpc("service", "cancel_unpaid_order", { p_stripe_session_id: key });
  await s.cancel(other.order_id);
  same((await h.rows("select to_email, status from events.guest_emails where event_id = $1 and kind = 'order_cancelled' order by to_email", [id])), [{ to_email: "cas@example.test", status: "queued" }, { to_email: "una@example.test", status: "skipped" }], "only a real cancellation is emailed");
  for (let i = 0; i < 2; i += 1) await h.as("service", "insert into events.guest_emails (kind, to_email, dedupe_key, status) values ('start', '', 'guest_emails:start', 'skipped') on conflict (dedupe_key) do nothing");
  same((await h.one("select count(*)::int as n from events.guest_emails where kind = 'start'")).n, 1, "the app can mark when it started");
  same((await h.rpc("service", "claim_guest_emails", { p_limit: 50 })).filter((row) => row.status === "skipped" || row.kind === "start"), [], "and that mark is never sent");
}

// Campaigns and sequences: nothing in the database starts or sends one by itself.
async function nothingSends(h) {
  const timers = (await h.rows("select jobname, command from cron.job order by 1"));
  same(timers.filter((t) => /campaign|sequence|claim_messages|claim_enrolments/i.test(t.command)), [], "no timer sends a campaign");
  const calls = await h.rows(`select p.proname as name from pg_proc p where p.pronamespace = 'events'::regnamespace and pg_get_functiondef(p.oid) ~ 'events\\.(claim_messages|claim_enrolments|finish_campaigns)\\(' and p.proname not in ('claim_messages', 'claim_enrolments', 'finish_campaigns')`);
  same(calls, [], "no function or trigger hands out campaign messages");
  const [campaign] = await h.as(OWNER, "insert into events.campaigns (project_id, name, status, scheduled_at) values ($1, 'News', 'scheduled', now() - interval '1 hour') returning id, status", [PROJECT]);
  same(campaign.status, "draft", "a browser can't schedule one");
  await h.db.query("insert into events.campaign_assets (project_id, module, name, active, config) values ($1, 'sequence', 'Welcome', true, '{}')", [PROJECT]);
  const s = shop(h);
  await s.buy({ p_event_id: await s.event({ tickets: [ticket()] }), p_tier_id: "std" });
  same((await h.one("select count(*)::int as n from events.sequence_enrolments")).n, 0, "a sale enrols nobody by itself");
  same((await h.one("select count(*)::int as n from events.message_sends")).n, 0, "and queues no message");
}

// ---- The app that is live today, between the database update and the release ---------------------------------------
async function todaysApp(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket({ qty: 9 })] });
  const old = await s.buy({ p_event_id: id, p_tier_id: "std", p_qty: 2, p_stripe_session_id: s.key(), p_meta: { tierId: "std" } });
  same([old.ok, old.created, (await s.counts(id)).sold], [true, true, 2], "it sells without a quote");
  const sign = await h.rpc(null, "register", { p_event_id: await s.event({}), p_form_id: null, p_name: "Ana", p_email: "ana@example.test", p_phone: null, p_party_size: 1, p_plus_ones: [], p_dietary: null, p_accessibility: null, p_answers: {}, p_require_approval: false, p_allow_waitlist: true, p_source: "Online", p_enforce_capacity: true });
  same(sign[0]?.status, "Confirmed", `a visitor signs up from the page: ${sign.error}`);
  same((await h.rpc(null, "has_waitlisted_registration", { p_event_id: id, p_email: "ana@example.test" }))[0].has_waitlisted_registration, false, "the page can ask about the waitlist");
  yes(!(await h.rpc(null, "attribute_affiliate_order", { p_order_id: old.order_id, p_ref: "none", p_code: null })).error, "a partner's sale is still credited from the page");
  await h.db.query("insert into events.checkin_staff_roles (project_id, name, type, permissions, access_code, active) values ($1, 'Door', 'staff', '{\"canScan\": true}', '1000000001', true)", [PROJECT]);
  const door = await h.rpc(null, "checkin_search", { p_event: id, p_code: "1000000001", p_query: "Ana", p_session: null });
  same(door.length, 1, `the door finds a guest: ${door.error}`);
  const admitted = (await h.rpc(null, "checkin_admit", { p_event: id, p_code: "1000000001", p_registration: null, p_order: old.order_id, p_name: "" }))[0];
  same(admitted.checkin_admit?.ok, true, "and lets them in");
  const entry = (await s.line(id, "std", 1))[0];
  same((await h.rpc("service", "book_waitlist_entry", { p_entry_id: entry, p_price: 20, p_key: s.key(), p_intent: "pi" }))[0].ok, true, "the line books without a quote");
  const gone = await s.buy({ p_event_id: id, p_tier_id: "std" });
  same((await h.as(OWNER, "update events.event_orders set status = 'cancelled', cancelled_at = now() where id = $1", [gone.order_id])).changed, 1, "an organiser cancels from the dashboard");
  same((await s.refund(old.order_id, 40))[0].ok, true, "a refund is recorded");
  await s.balanced(id, "the live app");
}
const closedToVisitors = async (h) => {
  for (const [name, args] of [["register", { p_event_id: PROJECT }], ["has_waitlisted_registration", { p_event_id: PROJECT, p_email: "a@example.test" }], ["attribute_affiliate_order", { p_order_id: PROJECT, p_ref: "a", p_code: null }]]) {
    yes(/permission denied/.test((await h.rpc(null, name, args)).error), `${name} is for the server only afterwards`);
  }
};

// Orders that were closed before these files ran: one whose places the live version already gave back, and one from before that.
async function seedOld(h) {
  const s = shop(h);
  const id = await s.event({ tickets: [ticket({ qty: 9 })], ticketSold: { std: 3 } }, { sold: 3 });
  const add = async (metadata) => (await h.one("insert into events.event_orders (event_id, project_id, buyer_name, buyer_email, ticket_name, quantity, total, status, cancelled_at, metadata) values ($1, $2, 'Old', 'old@example.test', 'Standard', 1, 20, 'cancelled', now(), $3) returning id", [id, PROJECT, JSON.stringify(metadata)])).id;
  const freed = await add({ tierId: "std", placesFreed: true });
  const legacy = await add({ tierId: "std" });
  // Rows the other files fill in or change: a partner's sale that was refunded since, one in a draft payout, a teammate without an account.
  const affiliate = (await h.one("insert into events.affiliates (project_id, slug, name, email) values ($1, 'pat', 'Pat', 'pat@example.test') returning id", [PROJECT])).id;
  const program = (await h.one("insert into events.affiliate_programs (project_id, event_id, name) values ($1, $2, 'Partners') returning id", [PROJECT, id])).id;
  const enrolment = (await h.one("insert into events.affiliate_enrolments (program_id, affiliate_id, ref_slug, code) values ($1, $2, 'pat', 'PAT') returning id", [program, affiliate])).id;
  const payout = (await h.one("insert into events.affiliate_payouts (project_id, affiliate_id, amount, state) values ($1, $2, 2, 'draft') returning id", [PROJECT, affiliate])).id;
  const commission = async (order, fields) => (await h.one("insert into events.affiliate_commissions (project_id, program_id, enrolment_id, affiliate_id, order_id, amount, state, payout_id) values ($1, $2, $3, $4, $5, 2, $6, $7) returning id", [PROJECT, program, enrolment, affiliate, order, fields.state, fields.payout || null])).id;
  const open = (await h.one("insert into events.event_orders (event_id, project_id, buyer_name, buyer_email, ticket_name, quantity, total, metadata) values ($1, $2, 'Old', 'old2@example.test', 'Standard', 1, 20, '{\"tierId\":\"std\"}') returning id", [id, PROJECT])).id;
  const refunded = await commission(freed, { state: "approved" });
  const drafted = await commission(open, { state: "paid", payout });
  await h.db.query("insert into events.event_team_members (event_id, project_id, email, name, role, status) values ($1, $2, 'new@example.test', 'New', 'staff', 'active')", [id, PROJECT]);
  await h.db.query("insert into events.registrations (event_id, project_id, name, email, status) values ($1, $2, 'Wim', 'wim@example.test', 'Waitlisted')", [id, PROJECT]);
  await h.db.query("update events.events set sold = 3 where id = $1", [id]);
  return { id, freed, legacy, refunded, drafted, touched: (await h.one("select updated_at from events.event_orders where id = $1", [freed])).updated_at };
}
async function checkOld(h, { id, freed, legacy, refunded, drafted, touched }) {
  const s = shop(h);
  const state = async (commission) => (await h.one("select state from events.affiliate_commissions where id = $1", [commission])).state;
  same([await state(refunded), await state(drafted)], ["reversed", "approved"], "partners' sales are put right");
  same((await h.one("select status from events.event_team_members where event_id = $1", [id])).status, "invited", "a teammate without an account becomes an invitation");
  same((await h.one("select updated_at from events.event_orders where id = $1", [freed])).updated_at, touched, "an old order isn't touched otherwise");
  await s.closeAgain(freed);
  same((await s.counts(id)).sold, 3, "places the live version gave back aren't given back again");
  await s.closeAgain(legacy);
  await s.closeAgain(legacy);
  same((await s.counts(id)).sold, 2, "an order from before that gives its place back once");
}

// ---- The three roads -------------------------------------------------------------------------------------------------
const fresh = await openDb();
await fresh.applyAll(files);
const wanted = await shape(fresh);
await fresh.close();

const live = files.filter((name) => name.slice(0, 14) <= LIVE);
const todo = files.filter((name) => !live.includes(name) && !HELD_BACK.includes(name));
const h = await openDb();
await h.applyAll(live);
const old = await seedOld(h);
for (const name of todo.filter((file) => file < AFTER_CODE)) await h.apply(name);
await todaysApp(h);
for (const name of todo.filter((file) => file >= AFTER_CODE)) await h.apply(name);
await closedToVisitors(h);
same((await h.one("select to_regclass('events.guest_emails') as t")).t, null, "the guest emails update is still held back");

const everything = async () => {
  for (const part of [selling, saleRules, freedOnce, signUps, versions, people, visitors, nothingSends, withoutTheMailQueue]) await part(h);
};
await checkOld(h, old);
await everything();
for (const name of HELD_BACK) await h.apply(name);
same(differences(wanted, await shape(h)), [], "a fresh database and the live one end up the same");
await h.db.exec("delete from events.campaign_assets; delete from events.campaigns");
await everything();
await theMailQueue(h);
await h.close();
console.log(`Everything database checks passed: ${checks}`);
