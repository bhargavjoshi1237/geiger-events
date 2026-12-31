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
const [up, down] = (await read("20261231160000_waitlist_card_holds.sql")).split("-- @up")[1].split("-- @down");
const seats = await read("20261223130000_seat_selling.sql");
const releases = await read("20260904090000_ticket_releases.sql");
const access = await read("20261222110000_project_access_rules.sql");

const PROJECT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.role', true), ''), 'service_role') $$;
  grant usage on schema auth to anon, authenticated;
  create schema events; create schema events_push; create schema net; create schema cron;
  grant usage on schema events to anon, authenticated, service_role;
  alter default privileges in schema events grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema events grant all on routines to anon, authenticated, service_role;
  create table public.projects (id uuid primary key);
  insert into public.projects values ('${PROJECT}'), ('${OTHER}');
  create function events.can_access_project(target uuid) returns boolean language sql as $$ select target = '${PROJECT}' $$;
  create function events.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
  create table events.events (
    id uuid primary key default gen_random_uuid(), project_id uuid, name text, status text not null default 'On sale', capacity integer default 0, sold integer not null default 0,
    revenue numeric(14, 2) not null default 0, metadata jsonb not null default '{}', deleted_at timestamptz
  );
  create table events.event_orders (
    id uuid primary key default gen_random_uuid(), event_id uuid references events.events (id) on delete cascade, project_id uuid, buyer_name text, buyer_email text,
    ticket_name text, ticket_price numeric, quantity integer, total numeric, refunded_total numeric not null default 0, metadata jsonb, status text not null default 'confirmed',
    cancelled_at timestamptz, stripe_session_id text unique, stripe_payment_intent_id text
  );
  create table events.order_events (
    id uuid primary key default gen_random_uuid(), order_id uuid references events.event_orders (id) on delete cascade, project_id uuid, type text, summary text, actor text default ''
  );
  create table events.registrations (
    id uuid primary key default gen_random_uuid(), event_id uuid references events.events (id) on delete cascade, project_id uuid, name text not null default '',
    email text not null default '', status text not null default 'Confirmed', source text not null default 'Online', party_size integer not null default 1,
    waitlist_position integer, created_at timestamptz not null default now(), deleted_at timestamptz
  );
  create table events.portal_members (id uuid primary key default gen_random_uuid(), email text, name text not null default '');
  create unique index on events.portal_members (lower(email));
  create table events.seat_map_sections (id uuid primary key default gen_random_uuid(), seat_map_id uuid, kind text, capacity integer);
  create table events.seat_assignments (id uuid primary key default gen_random_uuid(), event_id uuid, seat_id uuid, order_id uuid, ticket_id text, status text, released_at timestamptz);
  create table events.booth_assignments (id uuid primary key default gen_random_uuid(), event_id uuid, booth_id uuid, order_id uuid, released_at timestamptz);
  create table events_push.runtime (id boolean primary key default true, base_url text, secret text, paused boolean not null default false);
  insert into events_push.runtime (base_url, secret) values ('https://x.test/events/', 's');
  create table net.sent (url text, headers jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) returns bigint language sql as $$ insert into net.sent values (url, headers) returning 1::bigint $$;
  create table cron.job (jobid serial, jobname text, schedule text, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values (n, s, c) returning jobid::bigint $$;
  create function cron.unschedule(i integer) returns boolean language sql as $$ delete from cron.job where jobid = i returning true $$;
`);
await db.exec([real(releases, "unlocked_release_qty"), real(seats, "earlybird_off"), real(seats, "standing_places_left"), real(seats, "buy_ticket"), real(access, "require_project_access")].join("\n"));
await db.exec(up);
// Safe to run again, and only ever one timer.
await db.exec(up);

let checks = 0;
const same = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const one = async (sql, values = []) => (await db.query(sql, values)).rows[0];
const tickets = [{ id: "adult", name: "Adult", price: 10, qty: 2 }, { id: "child", name: "Child", price: 5, qty: 0 }];
const newEvent = async ({ capacity = 2, rules = {}, ...metadata } = {}, project = PROJECT) =>
  (await one("insert into events.events (project_id, name, capacity, metadata) values ($1, 'Gala', $2, $3) returning id", [project, capacity, { tickets, waitlistRules: rules, ...metadata }])).id;
const stock = async (id) => {
  const e = await one("select sold, revenue::float as revenue, coalesce((metadata->'ticketSold'->>'adult')::int, 0) as adult from events.events where id = $1", [id]);
  return [e.sold, e.adult, e.revenue];
};
const buy = async (event, key, qty = 1, meta = {}) =>
  one(`select ok, order_id from events.buy_ticket(p_event_id => $1, p_name => 'Ada', p_email => 'ada@example.test', p_ticket => 'Adult', p_price => 10, p_qty => $2,
       p_meta => $3, p_stripe_session_id => $4, p_tier_id => 'adult')`, [event, qty, { tierId: "adult", ...meta }, key]);
const join = (event, email, qty = 1, ticket = "adult") => one("select * from events.join_waitlist($1, $2, 'Adult', $3, 'Guest', $4)", [event, ticket, qty, email]);
const entry = (id) => one("select * from events.waitlist_entries where id = $1", [id]);
const guest = async (id) => one("select r.status, r.waitlist_position as position from events.registrations r join events.waitlist_entries w on w.registration_id = r.id where w.id = $1", [id]);
const due = async () => (await db.query("select * from events.waitlist_due()")).rows.map((r) => r.waitlist_due);
const set = (id, patch) => db.query(`update events.waitlist_entries set ${Object.keys(patch).map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`, [id, ...Object.values(patch)]);
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const soon = (minutes) => ago(-minutes);

same((await one("select count(*)::int as n from cron.job where jobname = 'events-waitlist'")).n, 1, "one timer");

// Joining: a place in line per email, in order, and the organiser's own additions keep theirs.
{
  const id = await newEvent();
  const [a, b] = [await join(id, "a@x.test"), await join(id, "b@x.test", 2)];
  same([a.created, b.created], [true, true], "both joined");
  same((await join(id, " A@x.test ")), { entry_id: a.entry_id, created: false }, "the same address is one place");
  await db.query("insert into events.registrations (event_id, project_id, email, status, waitlist_position) values ($1, $2, 'door@x.test', 'Waitlisted', 3)", [id, PROJECT]);
  const door = await join(id, "door@x.test", 2);
  same([(await guest(door.entry_id)).position, (await one("select party_size from events.registrations where email = 'door@x.test'")).party_size], [3, 2], "someone added by hand keeps their place");
  same((await db.query("select place from events.waitlist_line($1) order by place", [id])).rows.map((r) => r.place), [1, 2, 3], "three in line");
  await assert.rejects(join("33333333-3333-4333-8333-333333333333", "a@x.test"), /EVENT_NOT_FOUND/); checks++;
}

// A refund puts tickets back on sale once, and only when the whole order was refunded.
{
  const id = await newEvent();
  const { order_id } = await buy(id, "cs_r", 2);
  same((await one("select events.restock_order($1) as n", [order_id])).n, 0, "a paid order isn't restocked");
  await db.query("update events.event_orders set refunded_total = 5 where id = $1", [order_id]);
  same((await one("select events.restock_order($1) as n", [order_id])).n, 0, "nor a partly refunded one");
  await db.query("update events.event_orders set refunded_total = 20 where id = $1", [order_id]);
  same((await one("select events.restock_order($1, 'me') as n", [order_id])).n, 2, "a refunded one is");
  same((await one("select events.restock_order($1) as n", [order_id])).n, 0, "but once");
  same((await stock(id)).slice(0, 2), [0, 0], "both places are free");
  same((await one("select summary from events.order_events where order_id = $1", [order_id])).summary, "2 tickets went back on sale", "and it's on the timeline");
}

// An unpaid booking still goes back whole, and can't be restocked on top.
{
  const id = await newEvent();
  const { order_id } = await buy(id, "cs_u", 1);
  same((await one("select events.cancel_unpaid_order('cs_u') as n")).n, 1, "cancelled");
  same(await stock(id), [0, 0, 0], "places and revenue are back");
  same((await one("select events.restock_order($1) as n", [order_id])).n, 0, "nothing left to free");
}

// An offer takes the places off sale, for the guest alone.
{
  const id = await newEvent();
  await buy(id, "cs_o1", 1);
  const a = (await join(id, "a@x.test")).entry_id;
  const b = (await join(id, "b@x.test")).entry_id;
  const offer = async (e) => (await one("select events.offer_waitlist_place($1, $2) as ok", [e, soon(60)])).ok;
  same([await offer(a), await offer(b)], [true, false], "one place, one offer");
  same((await stock(id)).slice(0, 2), [2, 2], "it counts as sold");
  same((await buy(id, "cs_o2", 1)).ok, false, "so nobody else can buy it");
  const booked = await one("select * from events.book_waitlist_entry($1, 10, 'cs_o3', 'pi_3')", [a]);
  same([booked.ok, booked.created, (await stock(id))], [true, true, [2, 2, 20]], "the guest can, and it isn't counted twice");
  same([(await entry(a)).state, await guest(a)], ["booked", { status: "Confirmed", position: null }], "and is off the list");
  same((await one("select * from events.book_waitlist_entry($1, 10, 'cs_o3')", [a])).order_id, booked.order_id, "the same payment finds its order again");
  await assert.rejects(db.query("select * from events.book_waitlist_entry($1, 10, 'cs_o4')", [a]), /WAITLIST_GONE/, "a second one isn't taken for it"); checks++;
  same((await one("select events.end_waitlist_offer($1) as ok", [a])).ok, false, "a taken offer can't end");
}

// An offer nobody took.
{
  const id = await newEvent({ capacity: 1 });
  const a = (await join(id, "a@x.test")).entry_id;
  await one("select events.offer_waitlist_place($1, $2)", [a, ago(1)]);
  same((await due()).includes(id), true, "the timer sees it");
  await set(a, { pay_until: soon(20) });
  same((await due()).includes(id), false, "but not while the guest is paying");
  same((await one("select events.end_waitlist_offer($1) as ok", [a])).ok, true, "it ends");
  same([(await stock(id)).slice(0, 2), (await entry(a)).state], [[0, 0], "lapsed"], "and the place is free");
  same((await one("select events.end_waitlist_offer($1) as ok", [a])).ok, false, "once");
}

// Sold out while the card was on hold: nothing changes, so the guest keeps their hold.
{
  const id = await newEvent({ capacity: 1 });
  await buy(id, "cs_s1", 1);
  const a = (await join(id, "a@x.test")).entry_id;
  await set(a, { state: "taking", pay_ref: "cs_s2" });
  await assert.rejects(db.query("select * from events.book_waitlist_entry($1, 10, 'cs_s2')", [a]), /WAITLIST_SOLD_OUT/); checks++;
  same([(await entry(a)).state, (await guest(a)).status, (await stock(id)).slice(0, 2)], ["taking", "Waitlisted", [1, 1]], "nothing moved");
}

// Booked, but the card then couldn't be charged: back in the same place in line.
{
  const id = await newEvent({ capacity: 5 });
  await join(id, "first@x.test");
  const b = (await join(id, "b@x.test", 2)).entry_id;
  await set(b, { state: "taking", pay_ref: "cs_c1", hold_until: soon(60) });
  await one("select * from events.book_waitlist_entry($1, 10, 'cs_c1')", [b]);
  same([(await entry(b)).state, (await due()).includes(id)], ["taking", false], "booked, and still being charged");
  await db.exec("alter table events.waitlist_entries disable trigger waitlist_entries_touch");
  await set(b, { updated_at: ago(6) });
  await db.exec("alter table events.waitlist_entries enable trigger waitlist_entries_touch");
  same((await due()).includes(id), true, "a charge that stopped halfway is picked up");
  await one("select events.unbook_waitlist_entry($1, 'cs_c1', 'declined')", [b]);
  same([(await entry(b)).state, (await entry(b)).note, (await entry(b)).order_id, await guest(b), await stock(id)],
    ["waiting", "declined", null, { status: "Waitlisted", position: 2 }, [0, 0, 0]], "everything is as it was");
  const again = await one("select * from events.book_waitlist_entry($1, 10, 'cs_c2')", [b]);
  same([again.ok, again.created], [true, true], "and a new card works");
  same((await one("select * from events.book_waitlist_entry($1, 10, 'cs_c2')", [b])).created, false, "hearing about it twice books once");
  await assert.rejects(db.query("select * from events.book_waitlist_entry($1, 10, 'cs_c3')", [b]), /WAITLIST_GONE/); checks++;
  await one("select events.unbook_waitlist_entry($1, 'cs_c1', 'late')", [b]);
  same((await entry(b)).state, "booked", "a late message about the old card changes nothing");
}

// A guest whose offer ran out can ask again, and goes to the back.
{
  const id = await newEvent();
  const a = (await join(id, "a@x.test", 1)).entry_id;
  await join(id, "b@x.test");
  await one("select events.offer_waitlist_place($1, $2) as ok", [a, soon(60)]);
  await one("select events.end_waitlist_offer($1) as ok", [a]);
  same((await entry(a)).state, "lapsed", "the offer ran out");
  const again = await join(id, "a@x.test", 2);
  same([again.entry_id, again.created, (await entry(a)).state, (await entry(a)).quantity, await guest(a)], [a, false, "waiting", 2, { status: "Waitlisted", position: 3 }], "back in line, at the end");
}

// Someone the organiser took off the list can't be booked from it.
{
  const id = await newEvent();
  const a = (await join(id, "a@x.test")).entry_id;
  await set(a, { state: "held", pay_ref: "cs_d", hold_until: soon(60) });
  await db.query("update events.registrations set status = 'Declined' where id = $1", [(await entry(a)).registration_id]);
  await assert.rejects(db.query("select * from events.book_waitlist_entry($1, 10, 'cs_d')", [a]), /WAITLIST_GONE/); checks++;
  same((await due()).includes(id), true, "their hold is let go by the timer");
}

// When the timer has work.
{
  const rules = { cardHolds: true, holdFirst: 1 };
  const id = await newEvent({ capacity: 1, rules });
  const { order_id } = await buy(id, "cs_t1", 1);
  const a = (await join(id, "a@x.test")).entry_id;
  const b = (await join(id, "b@x.test")).entry_id;
  same((await due()).includes(id), true, "the first in line hasn't been told they can hold a card");
  await set(a, { invited_at: ago(0) });
  same((await due()).includes(id), false, "the second is outside the range");
  await set(a, { state: "held", pay_ref: "cs_t2", hold_until: soon(60) });
  same((await due()).includes(id), false, "a hold waits while it's sold out");
  await db.query("update events.event_orders set refunded_total = total where id = $1", [order_id]);
  await one("select events.restock_order($1)", [order_id]);
  same((await due()).includes(id), true, "until a place opens");
  await db.query("update events.events set status = 'Sold out' where id = $1", [id]);
  same((await due()).includes(id), false, "but not when the organiser closed sales by hand");
  await set(a, { hold_until: ago(1) });
  same((await due()).includes(id), true, "an ended hold is let go even then");
  await set(a, { state: "left", hold_until: null });
  await db.query("update events.registrations set status = 'Cancelled' where id = $1", [(await entry(a)).registration_id]);
  same((await due()).includes(id), true, "the second moves into the range");
  await set(b, { invited_at: ago(0) });
  await db.query("delete from net.sent");
  await one("select events.waitlist_kick()");
  const sent = async () => (await db.query("select url, headers->>'Authorization' as auth from net.sent")).rows;
  const others = await due();
  if (others.length) same((await sent())[0], { url: "https://x.test/events/api/internal/waitlist/run", auth: "Bearer s" }, "the app is woken at the right address");
  await db.exec("delete from events.waitlist_entries; delete from net.sent");
  await one("select events.waitlist_kick()");
  same(await sent(), [], "and left alone when there's nothing to do");
}

// Auto-promote covers guests without a card, and only when it's on.
{
  const id = await newEvent({ capacity: 3 });
  await join(id, "a@x.test", 2);
  same(await due(), [], "off");
  await db.query("update events.events set metadata = jsonb_set(metadata, '{waitlistRules,autoPromote}', 'true') where id = $1", [id]);
  same(await due(), [id], "on");
  await buy(id, "cs_a1", 2);
  same(await due(), [], "one place isn't enough for two");
}

// An event without ticket types counts people against its capacity alone.
{
  const id = await newEvent({ tickets: [], rules: { autoPromote: true } });
  const sale = (key) => one("select ok, order_id from events.buy_ticket(p_event_id => $1, p_name => 'Ada', p_email => 'ada@example.test', p_ticket => 'Free registration', p_price => 0, p_qty => 1, p_stripe_session_id => $2)", [id, key]);
  const first = await sale("free_1");
  await sale("free_2");
  same((await sale("free_3")).ok, false, "full");
  const a = (await join(id, "a@x.test", 1, "")).entry_id;
  same(await due(), [], "nothing to do while it's full");
  await db.query("update events.event_orders set cancelled_at = now() where id = $1", [first.order_id]);
  same((await one("select events.restock_order($1) as n", [first.order_id])).n, 1, "a cancelled sign-up frees its place");
  same(await due(), [id], "so there's a place to hand out");
  const booked = await one("select * from events.book_waitlist_entry($1, 0)", [a]);
  const row = await one("select e.sold, e.metadata->'ticketSold' as tiers, o.metadata->>'tierId' as tier from events.events e join events.event_orders o on o.id = $2 where e.id = $1", [id, booked.order_id]);
  same([booked.ok, row.sold, row.tier, Object.keys(row.tiers || {})], [true, 2, null, []], "booked without inventing a ticket type");
}

// Who may read and call what.
{
  const mine = await newEvent();
  const theirs = await newEvent({}, OTHER);
  await join(mine, "a@x.test");
  await join(theirs, "b@x.test");
  const as = (role, sql) => db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); return (await tx.query(sql)).rows; });
  same((await as("authenticated", `select event_id from events.waitlist_entries where event_id in ('${mine}', '${theirs}')`)).map((r) => r.event_id), [mine], "members see their own project's list");
  await assert.rejects(as("authenticated", "select access_token from events.waitlist_entries"), /permission denied/);
  await assert.rejects(as("anon", "select id from events.waitlist_entries"), /permission denied/);
  await assert.rejects(as("authenticated", "update events.waitlist_entries set state = 'booked'"), /permission denied/);
  for (const role of ["anon", "authenticated"]) {
    for (const call of ["book_waitlist_entry(gen_random_uuid(), 0)", `join_waitlist('${mine}', 'adult', '', 1, '', 'x@x.test')`, "waitlist_due()", "waitlist_kick()", "cancel_unpaid_order('x')"]) {
      await assert.rejects(as(role, `select events.${call}`), /permission denied/, `${role} ${call}`); checks++;
    }
  }
  checks += 3;

  // Members restock their own project's orders, and nobody else's.
  const member = (order) => db.transaction(async (tx) => {
    await tx.exec("set local role authenticated; set local request.role = 'authenticated'");
    return (await tx.query("select events.restock_order($1) as n", [order])).rows[0].n;
  });
  const own = (await buy(mine, "cs_member_own", 1)).order_id;
  const other = (await buy(theirs, "cs_member_other", 1)).order_id;
  await db.query("update events.event_orders set cancelled_at = now()");
  same(await member(own), 1, "their own");
  await assert.rejects(member(other), /Project access denied/); checks++;
  await assert.rejects(as("anon", "select events.restock_order(gen_random_uuid())"), /permission denied/); checks++;
}

await db.exec(down);
same((await one("select count(*)::int as n from cron.job")).n, 0, "undoing it stops the timer");
same((await one("select events.cancel_unpaid_order('nothing') as n")).n, 0, "and cancelling unpaid orders still works");
console.log(`Waiting list database checks passed: ${checks}`);
