import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// An isolated PostgreSQL runtime; never connects to the configured Supabase.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const read = async (name) => (await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const real = (file, name) => {
  const text = file.match(new RegExp(`create or replace function events\\.${name}\\([\\s\\S]*?\\n\\$\\$;`))?.[0];
  assert.ok(text, `${name} wasn't found`);
  return text;
};
const [up, down] = (await read("20261231140000_card_rules.sql")).split("-- @up")[1].split("-- @down");
const [settings] = (await read("20261105150800_payment_settings.sql")).split("-- @up")[1].split("-- @down");
const seats = await read("20261223130000_seat_selling.sql");
const releases = await read("20260904090000_ticket_releases.sql");

const PROJECT = "11111111-1111-4111-8111-111111111111";
const MAP = "66666666-6666-4666-8666-666666666666";

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema events;
  grant usage on schema events to anon, authenticated, service_role;
  alter default privileges in schema events grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema events grant all on routines to anon, authenticated, service_role;
  create table public.projects (id uuid primary key);
  insert into public.projects values ('${PROJECT}');
  create function events.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
  create table events.events (
    id uuid primary key default gen_random_uuid(), project_id uuid, name text, capacity integer not null default 0, sold integer not null default 0,
    revenue numeric(14, 2) not null default 0, metadata jsonb not null default '{}', deleted_at timestamptz
  );
  create table events.event_orders (
    id uuid primary key default gen_random_uuid(), event_id uuid references events.events (id) on delete cascade, project_id uuid, buyer_name text, buyer_email text,
    ticket_name text, ticket_price numeric, quantity integer, total numeric, metadata jsonb, status text not null default 'confirmed', cancelled_at timestamptz,
    stripe_session_id text unique, stripe_payment_intent_id text
  );
  create table events.order_events (
    id uuid primary key default gen_random_uuid(), order_id uuid references events.event_orders (id) on delete cascade, project_id uuid, type text, summary text, actor text default ''
  );
  create table events.portal_members (id uuid primary key default gen_random_uuid(), email text, name text not null default '');
  create unique index on events.portal_members (lower(email));
  create table events.seat_map_sections (id uuid primary key default gen_random_uuid(), seat_map_id uuid, kind text, capacity integer);
  create table events.seats (id uuid primary key default gen_random_uuid(), seat_map_id uuid, active boolean not null default true);
  create table events.seat_holds (event_id uuid, seat_id uuid, session_token text, expires_at timestamptz);
  create table events.seat_assignments (
    id uuid primary key default gen_random_uuid(), event_id uuid, seat_id uuid, order_id uuid, attendee_name text, attendee_email text, ticket_id text,
    price numeric, status text, released_at timestamptz
  );
  create unique index on events.seat_assignments (event_id, seat_id) where released_at is null;
  create table events.booth_assignments (id uuid primary key default gen_random_uuid(), event_id uuid, booth_id uuid, order_id uuid, released_at timestamptz);
`);
await db.exec([
  real(releases, "unlocked_release_qty"), real(seats, "earlybird_off"), real(seats, "standing_places_left"), real(seats, "buy_ticket"), real(seats, "buy_seats"),
].join("\n"));
await db.exec(settings);
await db.exec("insert into events.event_orders (stripe_session_id) values ('cs_before')");
await db.exec(up);

let checks = 0;
const same = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const one = async (sql, values = []) => (await db.query(sql, values)).rows[0];
const newEvent = async (metadata, capacity = 100) =>
  (await one("insert into events.events (project_id, name, capacity, metadata) values ($1, 'Gala', $2, $3) returning id", [PROJECT, capacity, metadata])).id;
const stock = async (id) => {
  const e = await one("select sold, revenue::float as revenue, metadata->'ticketSold' as tickets, metadata->'slotsSold' as slots from events.events where id = $1", [id]);
  return { sold: e.sold, revenue: e.revenue, tickets: e.tickets || {}, slots: e.slots || {} };
};
const buy = async (event, session, { qty = 1, price = 10, tier = null, slot = null, meta = {}, bundle = null, attendees = null } = {}) => {
  const r = await one(
    `select * from events.buy_ticket(p_event_id => $1, p_name => 'Ada', p_email => 'ada@example.test', p_ticket => 'Ticket', p_price => $2, p_qty => $3, p_meta => $4,
       p_stripe_session_id => $5, p_tier_id => $6, p_slot_id => $7, p_bundle_id => $8, p_attendees => $9)`,
    // What lib/supabase/orders.js stores on an order beside the arguments.
    [event, price, qty, { ...meta, ...(tier ? { tierId: tier } : {}), ...(slot ? { slot: { id: slot } } : {}) }, session, tier, slot, bundle, attendees && JSON.stringify(attendees)],
  );
  assert.equal(r.ok, true, `${session} should book`);
  return r.order_id;
};
const cancel = async (session) => (await one("select events.cancel_unpaid_order($1) as n", [session])).n;
const tickets = [{ id: "adult", name: "Adult", price: 10, qty: 50 }, { id: "child", name: "Child", price: 5, qty: 50 }];

// A plain order in a time slot, next to one that was paid for.
{
  const id = await newEvent({ tickets, slots: [{ id: "early", capacity: 10 }] });
  await buy(id, "cs_paid", { qty: 2, tier: "adult", slot: "early" });
  const before = await stock(id);
  const order = await buy(id, "cs_unpaid", { qty: 3, tier: "adult", slot: "early" });
  same((await stock(id)).tickets, { adult: 5 }, "booked");
  same(await cancel("cs_unpaid"), 1, "one order cancelled");
  same(await stock(id), before, "stock, slot and revenue are back");
  const row = await one("select status, cancelled_at is not null as stamped from events.event_orders where id = $1", [order]);
  same(row, { status: "cancelled", stamped: true }, "the order says cancelled");
  same((await one("select type from events.order_events where order_id = $1", [order])).type, "cancelled", "the timeline says so");
  same(await cancel("cs_unpaid"), 0, "a second call does nothing");
  same(await stock(id), before, "and takes nothing off twice");
  same(await cancel("cs_never_booked"), 0, "a session that never booked is fine");
}

// The emails for an order are claimed once, and never for orders from before the update, even when it runs again.
{
  await db.exec("alter table events.event_orders add column if not exists followed_up_at timestamptz default now(); alter table events.event_orders alter column followed_up_at drop default;");
  const claim = async (session) =>
    (await db.query("update events.event_orders set followed_up_at = now() where stripe_session_id = $1 and followed_up_at is null returning id", [session])).rows.length;
  same(await claim("cs_before"), 0, "an old order isn't followed up again");
  same([await claim("cs_paid"), await claim("cs_paid")], [1, 0], "a new order is claimed once");
}

// One order that mixes ticket types.
{
  const id = await newEvent({ tickets });
  const before = await stock(id);
  await buy(id, "cs_mixed", { qty: 3, price: 0, meta: { lines: [{ ticketId: "adult", name: "Adult", qty: 1, price: 10 }, { ticketId: "child", name: "Child", qty: 2, price: 5 }] } });
  same((await stock(id)).tickets, { adult: 1, child: 2 }, "each line counted");
  await cancel("cs_mixed");
  const after = await stock(id);
  same([after.sold, after.revenue, after.tickets], [before.sold, before.revenue, { adult: 0, child: 0 }], "each line given back");
}

// Two of a bundle that holds three tickets.
{
  const id = await newEvent({ tickets, bundles: [{ id: "family", name: "Family", price: 20, items: [{ ticketId: "adult", qty: 1 }, { ticketId: "child", qty: 2 }] }] });
  await buy(id, "cs_bundle", { qty: 2, bundle: "family" });
  same([(await stock(id)).sold, (await stock(id)).tickets], [6, { adult: 2, child: 4 }], "a bundle takes its items");
  await cancel("cs_bundle");
  same(await stock(id), { sold: 0, revenue: 0, tickets: { adult: 0, child: 0 }, slots: {} }, "and gives them all back");
}

// A group booking is one order per attendee, and only the first one carries the session.
{
  const id = await newEvent({ tickets });
  await buy(id, "cs_group", { qty: 3, tier: "adult", attendees: [{ name: "A", email: "a@x.test" }, { name: "B", email: "b@x.test" }, { name: "C", email: "c@x.test" }] });
  same(await cancel("cs_group"), 3, "every attendee's order is cancelled");
  same(await stock(id), { sold: 0, revenue: 0, tickets: { adult: 0 }, slots: {} }, "and the group's places are back");
}

// A seated order on a map that also has standing room under the same ticket.
{
  const section = (await one("insert into events.seat_map_sections (seat_map_id, kind, capacity) values ($1, 'ga', 5) returning id", [MAP])).id;
  const chairs = (await db.query("insert into events.seats (seat_map_id) values ($1), ($1) returning id", [MAP])).rows.map((r) => r.id);
  const id = await newEvent({ tickets, seating: { seatMapId: MAP, sectionTiers: { [section]: "adult" } } });
  const seat = (session) =>
    one(
      `select ok from events.buy_seats(p_event_id => $1, p_name => 'Ada', p_email => 'ada@example.test', p_ticket => 'Adult', p_price => 10, p_meta => '{"tierId":"adult"}',
         p_stripe_session_id => $2, p_tier_id => 'adult', p_seat_ids => $3, p_seat_token => 'mine')`,
      [id, session, chairs],
    );
  const standing = async () => (await one("select events.standing_places_left($1, 'adult') as n", [id])).n;
  await buy(id, "cs_standing", { qty: 2, tier: "adult" });
  same([(await seat("cs_seats")).ok, await standing()], [true, 3], "seats don't use standing places");
  same((await seat("cs_other")).ok, false, "a booked seat can't be sold again");
  await cancel("cs_seats");
  same(await standing(), 3, "cancelling seats doesn't invent standing places");
  same((await seat("cs_other")).ok, true, "the seats are on sale again");
}

// Nobody but the server may cancel a booking or read the rules.
for (const role of ["anon", "authenticated"]) {
  await assert.rejects(db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query("select events.cancel_unpaid_order('cs_paid')"); }), /permission denied/);
  for (const table of ["payment_settings", "event_card_rules"]) {
    await assert.rejects(db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query(`select * from events.${table}`); }), /permission denied/);
  }
  checks += 3;
}

// The event's own rules go with the event, and undoing the migration leaves demo mode alone.
{
  const id = await newEvent({ tickets });
  await db.query("insert into events.event_card_rules (event_id, project_id, card_rules) values ($1, $2, '{\"checks\":{\"cvc\":\"fail\"}}')", [id, PROJECT]);
  await db.query("delete from events.events where id = $1", [id]);
  same((await one("select count(*)::int as n from events.event_card_rules")).n, 0, "rules are deleted with the event");
  await db.query("insert into events.payment_settings (project_id, demo_mode) values ($1, true)", [PROJECT]);
  same((await one("select card_rules from events.payment_settings")).card_rules, {}, "rules start empty");
  await db.exec(down);
  same((await one("select demo_mode from events.payment_settings")).demo_mode, true, "demo mode survives the undo");
}

console.log(`Card rules database checks passed: ${checks}`);
