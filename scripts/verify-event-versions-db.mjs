import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { unsetDeals } from "../lib/agent/deals.js";

// An isolated PostgreSQL runtime; never connects to the configured Supabase.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const read = async (name) => (await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const parts = async (name) => (await read(name)).split("-- @up")[1].split("-- @down");
// One function out of a migration, as it runs in production.
const real = (file, name) => {
  const text = file.match(new RegExp(`create or replace function events\\.${name}\\([\\s\\S]*?\\n\\$\\$;`))?.[0];
  assert.ok(text, `${name} wasn't found`);
  return text;
};
const [up, down] = await parts("20261230145625_event_versions.sql");
const [agentUp] = await parts("20261230110000_agent_changes.sql");
const [draftCheckUp] = await parts("20261229100000_draft_check.sql");
const [guardUp] = (await parts("20261108200000_event_project_guards.sql"))[0].split("drop trigger");
const seats = await read("20261223130000_seat_selling.sql");
const releases = await read("20260904090000_ticket_releases.sql");
const sponsorship = await read("20260930150932_private_sponsorship_fills.sql");

const MINE = "11111111-1111-4111-8111-111111111111";
const THEIRS = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";
const PAT = "44444444-4444-4444-8444-444444444444";
const SESSION = "55555555-5555-4555-8555-555555555555";
const MAP = "66666666-6666-4666-8666-666666666666";

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema events; create schema auth; create schema cron;
  grant usage on schema events, auth to anon, authenticated, service_role;
  alter default privileges in schema events grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema events grant all on routines to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function events.can_access_project(target uuid) returns boolean language sql stable as $$ select auth.uid() is not null and target = '${MINE}'::uuid $$;
  create table events.venues (id uuid primary key default gen_random_uuid(), project_id uuid, name text, deleted_at timestamptz);
  create table events.events (
    id uuid primary key default gen_random_uuid(), project_id uuid, name text not null default 'Untitled event', status text not null default 'Draft', visibility text not null default 'Public',
    is_listable boolean not null default false, type text not null default 'In-person', event_date date, event_time text, timezone text not null default 'Europe/London', venue text,
    venue_id uuid references events.venues (id) on delete set null, address text, city text, capacity integer not null default 0, sold integer not null default 0, revenue numeric(14, 2) not null default 0,
    organizer text, summary text, cover_url text, gallery jsonb not null default '[]', metadata jsonb not null default '{}', updated_at timestamptz not null default now(), deleted_at timestamptz
  );
  create table events.event_orders (
    id uuid primary key default gen_random_uuid(), event_id uuid references events.events (id), project_id uuid, buyer_name text, buyer_email text, ticket_name text, ticket_price numeric,
    quantity integer, total numeric, metadata jsonb, stripe_session_id text, stripe_payment_intent_id text
  );
  create table events.portal_members (id uuid primary key default gen_random_uuid(), email text, name text not null default '');
  create unique index on events.portal_members (lower(email));
  create table events.event_sponsorship (event_id uuid primary key, spots jsonb);
  alter table events.events enable row level security;
  create policy member_all on events.events for all to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
  create policy public_read on events.events for select to anon, authenticated using (visibility <> 'Private');
`);
await db.exec(draftCheckUp);
await db.exec(guardUp);
await db.exec(agentUp);
await db.exec([
  real(releases, "unlocked_release_qty"), real(seats, "standing_places_left"), real(seats, "earlybird_off"), real(seats, "buy_ticket"),
  real(sponsorship, "public_sponsorship"), real(sponsorship, "project_sponsorship_metadata"), real(sponsorship, "event_merge_meta"),
  "create trigger events_sponsorship_public_snapshot before insert or update of metadata on events.events for each row execute function events.project_sponsorship_metadata();",
].join("\n"));
await db.exec(up);
await db.exec(up);

const rows = async (sql, values) => (await db.query(sql, values)).rows;
const one = async (sql, values) => (await rows(sql, values))[0];
const asOwner = async (work) => {
  await db.exec("reset role");
  const out = await work();
  await db.exec("set role authenticated");
  return out;
};
const be = (user) => db.query("select set_config('test.uid', $1, false)", [user]);
const rpc = async (name, args) => {
  const keys = Object.keys(args);
  const values = keys.map((key) => (args[key] && typeof args[key] === "object" ? JSON.stringify(args[key]) : args[key]));
  return (await one(`select events.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(", ")}) as out`, values)).out;
};
const make = (columns = {}, project = MINE) => asOwner(async () => {
  const row = { project_id: project, name: "Gala", status: "On Sale", ...columns };
  const keys = Object.keys(row);
  return (await one(`insert into events.events (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, keys.map((key) => row[key]))).id;
});
const now = (id) => asOwner(() => one("select * from events.events where id = $1", [id]));
const versions = (id) => asOwner(() => rows("select * from events.event_versions where event_id = $1 and deleted_at is null order by number", [id]));
const words = async (id) => (await versions(id)).map((v) => `${v.number} ${v.source}${v.name ? ` ${v.name}` : ""}`);
const merge = (id, patch) => rpc("event_merge_meta", { p_id: id, p_patch: patch });
const rename = (id, name) => db.query("update events.events set name = $1 where id = $2", [name, id]);
const older = (id, minutes) => asOwner(() => db.query("update events.event_versions set created_at = created_at - make_interval(mins => $2) where event_id = $1", [id, minutes]));
const detail = (id) => rpc("event_version_detail", { p_version: id });
const live = async (id) => rpc("make_event_version_live", { p_version: id, p_seen: (await detail(id)).mark });
const plan = async (id, starts, ends = null) => rpc("schedule_event_version", { p_version: id, p_seen: (await detail(id)).mark, p_starts: starts, p_ends: ends });
const due = (id, column, when = "1 minute") => asOwner(() => db.query(`update events.event_version_schedules set ${column} = now() - $2::interval where id = $1`, [id, when]));
const schedule = (id) => asOwner(() => one("select * from events.event_version_schedules where id = $1", [id]));
const run = () => asOwner(async () => (await one("select events.run_event_version_schedules() as n")).n);
const buy = (id, ticket, qty = 1) => asOwner(() => one("select * from events.buy_ticket($1, 'Ada', 'ada@example.com', 'Ticket', 25, $3, p_tier_id => $2)", [id, ticket, qty]));

await be(ME);
await db.exec("set role authenticated");

// The first change keeps the event from before it, then the change itself.
const GA = { id: "t1", name: "Standard", price: 25, qty: 100 };
const VIP = { id: "t2", name: "VIP", price: 80, qty: 10 };
const gala = await make({ metadata: { tickets: [GA, VIP], faq: [{ id: "f1", q: "Parking?", a: "Yes" }] } });
assert.deepEqual(await words(gala), []);
await rename(gala, "Gala 2027");
assert.deepEqual(await words(gala), ["1 edit Starting point", "2 edit"]);
const [first, second] = await versions(gala);
assert.equal(first.content.columns.name, "Gala");
assert.equal(first.created_by, null);
assert.equal(second.content.columns.name, "Gala 2027");
assert.equal(second.created_by, ME);

// Saves close together by one person are one version, by column or by settings.
await merge(gala, { description: "Hello" });
await rename(gala, "Gala Night");
assert.deepEqual(await words(gala), ["1 edit Starting point", "2 edit"]);
assert.equal((await versions(gala))[1].content.columns.name, "Gala Night");
assert.equal((await versions(gala))[1].content.metadata.description, "Hello");
// Someone else, some time later, or the assistant: a new one each time.
await be(PAT);
await rename(gala, "Pat's Gala");
await be(ME);
await rename(gala, "Gala Night");
await older(gala, 11);
await rename(gala, "Gala Evening");
const aiSave = (name) => rpc("agent_save", { p_event: gala, p_seen: {}, p_next: { columns: { name } } });
await aiSave("AI Gala");
await aiSave("AI Gala Two");
await rename(gala, "Gala Evening");
assert.deepEqual(await words(gala), ["1 edit Starting point", "2 edit", "3 edit", "4 edit", "5 edit", "6 ai", "7 edit"]);
assert.equal((await versions(gala))[5].content.columns.name, "AI Gala Two");
// A save that changes nothing, or only what a version doesn't hold, isn't one.
await rename(gala, "Gala Evening");
await merge(gala, { access: { password: true, passwordValue: "secret" }, seating: { seatMapId: "" } });
await db.query("update events.events set status = 'Draft', visibility = 'Unlisted', is_listable = true where id = $1", [gala]);
await db.query("update events.events set status = 'On Sale', visibility = 'Public' where id = $1", [gala]);
assert.equal((await versions(gala)).length, 7);
assert.ok(!JSON.stringify(await versions(gala)).includes("secret"));

// A sale counts on the event and never makes a version, not even the first one an event would have.
const fresh = await make({ capacity: 200, metadata: { tickets: [GA], slots: [{ id: "s1", label: "10:00", capacity: 5 }] } });
const sale = await buy(fresh, "t1", 2);
assert.equal(sale.ok, true);
await asOwner(() => db.query("update events.events set revenue = revenue - 5 where id = $1", [fresh]));
assert.equal((await now(fresh)).metadata.ticketSold.t1, 2);
assert.deepEqual(await words(fresh), []);
await buy(gala, "t2");
assert.equal((await versions(gala)).length, 7);

// Whatever breaks while keeping a version, the sale and the save still go through.
await asOwner(() => db.exec("alter table events.event_versions rename to event_versions_gone"));
await rename(fresh, "Fresh Two");
assert.equal((await buy(fresh, "t1")).ok, true);
await asOwner(() => db.exec("alter table events.event_versions_gone rename to event_versions"));
await asOwner(() => db.exec(`
  alter function events.version_content(events.events) rename to version_content_real;
  create function events.version_content(p_row events.events) returns jsonb language plpgsql as $$ begin raise exception 'broken'; end $$;`));
assert.equal((await buy(fresh, "t1")).ok, true);
await asOwner(() => db.exec("drop function events.version_content(events.events); alter function events.version_content_real(events.events) rename to version_content;"));
assert.equal((await now(fresh)).metadata.ticketSold.t1, 4);
assert.equal((await now(fresh)).name, "Fresh Two");
// The next save notices that the state before it was never kept.
await rename(fresh, "Fresh Three");
assert.deepEqual((await versions(fresh)).map((v) => v.content.columns.name), ["Fresh Two", "Fresh Three"]);

// Making one live brings its content back, leaves sales, status, visibility and the password alone, and can itself be taken back.
const before = await now(gala);
const back = await live(second.id);
assert.equal(back.row.name, "Gala Night");
assert.equal(back.row.metadata.description, "Hello");
assert.deepEqual(back.row.metadata.ticketSold, { t2: 1 });
assert.equal(back.row.sold, before.sold);
assert.equal(back.row.is_listable, true);
assert.equal(back.row.metadata.access.passwordValue, "secret");
const restored = (await versions(gala)).at(-1);
assert.equal(restored.source, "restored");
assert.equal(restored.from_number, 2);
assert.equal(restored.created_by, ME);
await rename(gala, "After");
assert.equal((await versions(gala)).at(-1).number, restored.number + 1);
assert.equal((await live((await versions(gala)).find((v) => v.number === 7).id)).row.name, "Gala Evening");

// An edit made while someone was looking isn't written over.
const looking = await detail(second.id);
await rename(gala, "Just Changed");
assert.deepEqual(await rpc("make_event_version_live", { p_version: second.id, p_seen: looking.mark }), { conflict: true });
assert.equal((await now(gala)).name, "Just Changed");
// A sale in between is no reason to stop.
const calm = await detail(second.id);
await buy(gala, "t1");
assert.equal((await rpc("make_event_version_live", { p_version: second.id, p_seen: calm.mark })).row.metadata.ticketSold.t1, 1);

// What can't go live says why and changes nothing.
const refusal = async (metadata, next, columns = {}) => {
  const id = await make({ metadata, ...columns });
  const { id: version } = await rpc("save_event_version", { p_event: id, p_name: "", p_patch: next });
  const { blocked } = await detail(version);
  const out = await live(version);
  assert.equal(out.refused ?? "", blocked);
  if (blocked) assert.deepEqual((await now(id)).metadata, metadata);
  return blocked;
};
const tickets = (...list) => ({ metadata: { tickets: list } });
assert.match(await refusal({ tickets: [GA, VIP], ticketSold: { t2: 3 } }, tickets(GA)), /already hold tickets.*VIP/);
assert.equal(await refusal({ tickets: [GA, VIP], ticketSold: { t1: 3 } }, tickets(GA)), "");
assert.match(await refusal({ slots: [{ id: "s1", label: "10:00" }], slotsSold: { s1: 1 } }, { metadata: { slots: [] } }), /booked time slots.*10:00/);
assert.match(await refusal({ tickets: [GA] }, tickets()), /no tickets left/);
assert.equal(await refusal({ tickets: [GA] }, tickets(), { status: "Draft" }), "");
assert.match(await refusal({}, { metadata: { ticketRules: { earlybird: true }, earlybird: { percent: 10 } } }), /Early-bird pricing/);
assert.equal(await refusal({ ticketRules: { donation: true } }, { metadata: { description: "x" } }), "");
assert.match(await refusal({ tickets: [GA, VIP], seating: { sectionTiers: { a: "t2" } } }, tickets(GA)), /seats or booths.*VIP/);
assert.match(await refusal({ tickets: [GA, VIP], seating: { levels: [{ id: "l", ticketIds: ["t2"] }] } }, tickets(GA)), /seats or booths/);
assert.equal(await refusal({ tickets: [GA], seating: { seatMapId: MAP } }, { columns: { venue: "Elsewhere" } }, { venue: "Hall" }), "");

// The discount rules are the assistant's own.
const numbers = [undefined, null, "", 0, "10", 15];
const deals = [];
for (const percent of numbers) for (const endAt of ["", "2027-01-01T10:00"]) for (const mode of ["flat", "percent"]) deals.push({ ticketRules: { earlybird: true }, earlybird: { percent, amount: percent, endAt, mode } });
for (const minSeats of numbers) deals.push({ ticketRules: { groupPurchase: true }, groupPurchase: { minSeats, discountPercent: 5 } }, { ticketRules: { groupPurchase: true }, groupPurchase: { minSeats: 5, discountPercent: minSeats } });
for (const suggestedAmounts of [undefined, null, [], [5]]) for (const allowCustom of [undefined, true, false]) for (const required of [true, false]) for (const minAmount of [undefined, "", 5]) deals.push({ ticketRules: { donation: true }, donation: { suggestedAmounts, allowCustom, required, minAmount } });
deals.push({}, { ticketRules: { earlybird: true } }, { ticketRules: { groupPurchase: true, donation: true, bundles: true } }, { ticketRules: { earlybird: "yes" } });
const TITLES = { earlybird: "Early-bird pricing", groupPurchase: "Group purchasing", donation: "Donations" };
for (const metadata of deals) {
  const { out } = await asOwner(() => one("select events.unset_deals($1) as out", [JSON.stringify(metadata)]));
  assert.deepEqual(out, unsetDeals(metadata).map((key) => TITLES[key]), JSON.stringify(metadata));
}

// Seats keep their venue link, a venue that is gone isn't linked again, and stock add-ons follow the inventory.
const hall = (await asOwner(() => one("insert into events.venues (project_id, name) values ($1, 'Hall') returning id", [MINE]))).id;
const shed = (await asOwner(() => one("insert into events.venues (project_id, name) values ($1, 'Shed') returning id", [MINE]))).id;
const seated = await make({ venue: "Hall", metadata: { tickets: [GA], purchasables: [{ id: "pur_inv_1", name: "Shirt", price: 20 }, { id: "p2", name: "Lunch" }] } });
await rename(seated, "Seated");
await db.query("update events.events set venue_id = $1 where id = $2", [hall, seated]);
await merge(seated, { seating: { seatMapId: MAP }, purchasables: [{ id: "pur_inv_1", name: "Shirt", price: 25 }, { id: "pur_inv_2", name: "Cap" }] });
const start = (await versions(seated))[0];
const linked = await live(start.id);
assert.equal(linked.row.venue_id, hall);
assert.equal(linked.row.metadata.seating.seatMapId, MAP);
assert.deepEqual(linked.row.metadata.purchasables, [{ id: "pur_inv_1", name: "Shirt", price: 25 }, { id: "p2", name: "Lunch" }, { id: "pur_inv_2", name: "Cap" }]);
const away = await rpc("save_event_version", { p_event: seated, p_name: "Away", p_patch: { columns: { venue: "Shed", venue_id: shed } } });
assert.match((await live(away.id)).refused, /another venue/);
await merge(seated, { seating: { seatMapId: "" } });
await asOwner(() => db.query("update events.venues set deleted_at = now() where id = $1", [shed]));
const moved = await live(away.id);
assert.equal(moved.row.venue, "Shed");
assert.equal(moved.row.venue_id, null);

// Sponsor deals stay as they are, whatever a version was made with.
await asOwner(() => db.query("insert into events.event_sponsorship values ($1, $2)", [seated, JSON.stringify([{ id: "gold", name: "Gold", fills: [] }])]));
await merge(seated, { description: "With sponsors" });
await live(start.id);
assert.equal((await now(seated)).metadata.sponsorship.spots[0].name, "Gold");
assert.ok(!JSON.stringify(await versions(seated)).includes("Gold"));

// Unsaved work kept as a version doesn't touch the event, and can't carry what versions leave out.
const calmEvent = await now(gala);
const kept = await rpc("save_event_version", { p_event: gala, p_name: " Summer look ", p_patch: { columns: { name: "Summer Gala", status: "Cancelled", capacity: "150", name2: 1 }, metadata: { pageDesign: { mode: "custom" }, ticketSold: { t1: 0 } } } });
assert.deepEqual(await now(gala), calmEvent);
const summer = (await versions(gala)).find((v) => v.id === kept.id);
assert.equal(summer.number, kept.number);
assert.equal(summer.name, "Summer look");
assert.equal(summer.source, "prepared");
assert.equal(summer.content.columns.capacity, 150);
assert.ok(!("status" in summer.content.columns) && !("ticketSold" in summer.content.metadata));
const shown = await detail(kept.id);
assert.equal(shown.live.columns.name, calmEvent.name);
assert.equal(shown.next.columns.name, "Summer Gala");
assert.equal((await live(kept.id)).row.status, "On Sale");

// Duplicate, rename and delete.
const copy = await rpc("duplicate_event_version", { p_version: kept.id });
await db.query("update events.event_versions set name = 'Copy' where id = $1", [copy.id]);
assert.equal((await versions(gala)).at(-1).name, "Copy");
assert.deepEqual((await versions(gala)).at(-1).content, summer.content);
assert.deepEqual(await rpc("delete_event_version", { p_version: copy.id }), { ok: true });
assert.equal(await detail(copy.id), null);
const again = await rpc("duplicate_event_version", { p_version: kept.id });
assert.equal(again.number, copy.number + 1);
const newest = (await versions(gala)).filter((v) => v.source !== "prepared").at(-1);
assert.match((await rpc("delete_event_version", { p_version: newest.id })).refused, /as it is now/);
await assert.rejects(db.query("update events.event_versions set content = '{}'"), (e) => e.code === "42501");
await assert.rejects(db.query("delete from events.event_versions"), (e) => e.code === "42501");

// The newest 50 automatic ones stay. Named, prepared and scheduled ones aren't counted and never go.
const busy = await make({ metadata: { tickets: [GA] } });
const ready = await rpc("save_event_version", { p_event: busy, p_name: "", p_patch: { columns: { name: "Ready" } } });
await rename(busy, "Busy 0");
const early = (await versions(busy)).at(-1);
await db.query("update events.event_versions set name = 'Keep me' where id = $1", [early.id]);
for (let i = 1; i <= 60; i += 1) {
  await be(i % 2 ? PAT : ME);
  await rename(busy, `Busy ${i}`);
}
await be(ME);
const left = await versions(busy);
assert.equal(left.filter((v) => v.source === "edit" && !v.name).length, 50);
assert.deepEqual(left.filter((v) => v.name || v.source === "prepared").map((v) => v.number), [1, 2, 3]);
assert.equal(left.at(-1).content.columns.name, "Busy 60");
assert.equal(left.at(-1).number, 63);

// The list a member sees, without content.
const list = await rpc("event_version_list", { p_event: gala });
assert.equal(list.versions[0].id, again.id);
assert.ok(list.versions.every((v) => !("content" in v)));
assert.equal(list.mark, list.versions.find((v) => v.id === newest.id).mark);

// Joining a scheduled change with later edits: only what both changed is a question, and lists follow whoever put them in order.
const join = async (nowValue, from, to, wins = false) => (await asOwner(() => one("select value, clash from events.merge_json($1, $2, $3, $4)", [...[nowValue, from, to].map((v) => (v === undefined ? null : JSON.stringify(v))), wins])));
const list3 = (...ids) => ids.map((id) => (typeof id === "string" ? { id } : id));
for (const [args, value, clash] of [
  [[1, 1, 2], 2, false],
  [[3, 1, 1], 3, false],
  [[3, 1, 2], 3, true],
  [[3, 1, 2, true], 2, true],
  [[{ a: 1, b: 9 }, { a: 1, b: 2 }, { a: 5 }], { a: 5, b: 9 }, true],
  [[{ a: 1, b: 2, c: 3 }, { a: 1, b: 2 }, { a: 5 }], { a: 5, c: 3 }, false],
  [[undefined, 1, 2], null, true],
  [[list3("a", "b"), list3("a", "b"), list3("b", "a", "c")], list3("b", "a", "c"), false],
  [[list3("b", "a", "new"), list3("a", "b"), list3("a", "b", "c")], list3("b", "a", "new", "c"), false],
  [[list3("a", "new", "b"), list3("a", "b"), list3("b", "a")], list3("b", "a", "new"), false],
  [[list3("a", { id: "b", n: 2 }), list3("a", "b"), list3("a")], list3("a", { id: "b", n: 2 }), true],
  [[list3("a", { id: "b", n: 2 }), list3("a", "b"), list3("a", { id: "b", m: 1 })], list3("a", { id: "b", n: 2, m: 1 }), false],
  [[[], list3("a"), list3("a", "b")], list3("b"), false],
  [["x", ["a"], ["a", "b"]], "x", true],
]) assert.deepEqual(await join(...args), { value, clash }, JSON.stringify(args));

// Times are the event's own. A schedule that makes no sense, or meets another, is turned down.
const summerSale = async (id, more = {}) => (await rpc("save_event_version", { p_event: id, p_name: "Sale", p_patch: { metadata: { tickets: [{ ...GA, price: 15 }, VIP], banner: "Sale", ...more } } })).id;
const shop = await make({ timezone: "America/New_York", metadata: { tickets: [GA, VIP], faq: [{ id: "f1", q: "Parking?" }] } });
const saleVersion = await summerSale(shop);
assert.match((await plan(saleVersion, "2020-01-01T10:00")).refused, /hasn't passed/);
assert.match((await plan(saleVersion, "2099-07-01T10:00", "2099-07-01T09:00")).refused, /go back after/);
const { id: saleId } = await plan(saleVersion, "2099-07-01T10:00", "2099-07-03T10:00");
assert.equal((await schedule(saleId)).starts_at.toISOString(), "2099-07-01T14:00:00.000Z");
assert.match((await plan(saleVersion, "2099-07-02T10:00")).refused, /already set for that time/);
assert.match((await plan(saleVersion, "2099-06-30T10:00", "2099-07-01T10:01")).refused, /already set for that time/);
assert.ok((await plan(saleVersion, "2099-07-03T10:00")).id);
assert.match((await rpc("delete_event_version", { p_version: saleVersion })).refused, /scheduled/);
const { id: same } = await rpc("save_event_version", { p_event: shop });
assert.match((await plan(same, "2099-08-01T10:00")).refused, /same as the event/);
assert.equal(await run(), 0);

// It goes live on time, keeps what others edited meanwhile, and goes back without undoing edits made during it.
await merge(shop, { faq: [{ id: "f1", q: "Is there parking?" }], tickets: [GA, { ...VIP, qty: 20 }] });
await due(saleId, "starts_at");
assert.equal(await run(), 1);
let event = await now(shop);
assert.deepEqual(event.metadata.tickets.map((t) => t.price), [15, 80]);
assert.equal(event.metadata.banner, "Sale");
assert.equal(event.metadata.faq[0].q, "Is there parking?");
assert.equal((await schedule(saleId)).state, "live");
const went = (await versions(shop)).at(-1);
assert.equal(went.source, "scheduled");
assert.equal(went.created_by, ME);
assert.equal(await run(), 0);
await merge(shop, { tickets: [{ ...event.metadata.tickets[0], qty: 120 }, event.metadata.tickets[1], { id: "t3", name: "Late", price: 5 }], description: "New words" });
await buy(shop, "t1", 3);
await due(saleId, "ends_at", "0 minutes");
await asOwner(() => db.query("update events.event_version_schedules set starts_at = now() - interval '1 day' where id = $1", [saleId]));
assert.equal(await run(), 1);
event = await now(shop);
assert.deepEqual(event.metadata.tickets, [{ ...GA, qty: 120 }, { ...VIP, qty: 20 }, { id: "t3", name: "Late", price: 5 }]);
assert.equal(event.metadata.banner, undefined);
assert.equal(event.metadata.description, "New words");
assert.equal(event.metadata.ticketSold.t1, 3);
assert.equal((await schedule(saleId)).state, "done");
assert.deepEqual((await schedule(saleId)).notes, {});

// A value both the schedule and a person changed stays as the person left it, and that is told.
const flash = await make({ metadata: { tickets: [GA] } });
const flashVersion = (await rpc("save_event_version", { p_event: flash, p_name: "Flash", p_patch: { metadata: { tickets: [{ ...GA, price: 10 }, { id: "t9", name: "Flash", price: 5, qty: 50, releases: [{ id: "r" }] }, { id: "t8", name: "Unsold", price: 1 }] } } })).id;
const { id: flashId } = await plan(flashVersion, "2099-01-01T10:00", "2099-01-02T10:00");
await due(flashId, "starts_at");
await run();
const during = (await now(flash)).metadata.tickets;
await merge(flash, { tickets: [{ ...during[0], price: 12 }, ...during.slice(1)] });
await asOwner(() => db.query("update events.events set metadata = metadata || '{\"ticketSold\": {\"t9\": 4}}' where id = $1", [flash]));
await due(flashId, "starts_at", "2 minutes");
await due(flashId, "ends_at");
await run();
event = await now(flash);
// Tickets people bought while it was live stay, sold out; the ones nobody bought go.
assert.deepEqual(event.metadata.tickets, [{ ...GA, price: 12 }, { id: "t9", name: "Flash", price: 5, qty: 4 }]);
assert.equal((await buy(flash, "t9")).ok, false);
assert.deepEqual((await schedule(flashId)).notes, { kept: ["tickets"], soldOut: ["Flash"] });
assert.equal((await rpc("event_version_list", { p_event: flash })).schedules.length, 1);
assert.equal(await rpc("cancel_event_version_schedule", { p_schedule: flashId, p_state: "done" }), true);
assert.equal((await rpc("event_version_list", { p_event: flash })).schedules.length, 0);

// The version wins over an edit made after it was scheduled, and that is told too.
const poster = await make({ metadata: { tickets: [GA], description: "Old" } });
const posterVersion = (await rpc("save_event_version", { p_event: poster, p_name: "", p_patch: { columns: { name: "Poster" }, metadata: { description: "Ours" } } })).id;
const { id: posterId } = await plan(posterVersion, "2099-01-01T10:00", "2099-01-02T10:00");
await merge(poster, { description: "Theirs" });
await due(posterId, "starts_at", "2 minutes");
await run();
assert.equal((await now(poster)).metadata.description, "Ours");
assert.deepEqual((await rpc("event_version_list", { p_event: poster })).schedules[0].notes, { replaced: ["description"] });
await due(posterId, "ends_at");
await run();
// Going back means back to what was there before, their edit included.
assert.equal((await now(poster)).metadata.description, "Theirs");
assert.deepEqual((await schedule(posterId)).notes, { replaced: ["description"] });

// Refused at its time: shown with the reason, and nothing changed.
const strict = await make({ metadata: { tickets: [GA, VIP] } });
const fewer = (await rpc("save_event_version", { p_event: strict, p_name: "Fewer", p_patch: tickets(GA) })).id;
const { id: strictId } = await plan(fewer, "2099-01-01T10:00");
await buy(strict, "t2");
await due(strictId, "starts_at");
await run();
assert.equal((await now(strict)).metadata.tickets.length, 2);
const refused = (await rpc("event_version_list", { p_event: strict })).schedules[0];
assert.equal(refused.state, "refused");
assert.match(refused.reason, /already hold tickets.*VIP/);
assert.equal(await rpc("cancel_event_version_schedule", { p_schedule: strictId, p_state: "refused" }), true);

// Called off before it starts, stopped from going back, late, and on a deleted event.
const quiet = await make({ metadata: { tickets: [GA, VIP] } });
const quietSale = await summerSale(quiet);
const { id: off } = await plan(quietSale, "2099-01-01T10:00", "2099-01-02T10:00");
assert.equal(await rpc("cancel_event_version_schedule", { p_schedule: off, p_state: "live" }), false);
assert.equal(await rpc("cancel_event_version_schedule", { p_schedule: off, p_state: "waiting" }), true);
await due(off, "starts_at");
assert.equal(await run(), 0);
const { id: stay } = await plan(quietSale, "2099-01-01T10:00", "2099-01-02T10:00");
await due(stay, "starts_at", "2 minutes");
await run();
assert.equal(await rpc("cancel_event_version_schedule", { p_schedule: stay, p_state: "live" }), true);
await due(stay, "ends_at");
assert.equal(await run(), 0);
assert.equal((await now(quiet)).metadata.banner, "Sale");
const other = (await rpc("save_event_version", { p_event: quiet, p_name: "", p_patch: { columns: { name: "Later" } } })).id;
const { id: late } = await plan(other, "2099-02-01T10:00", "2099-02-02T10:00");
await due(late, "starts_at", "2 hours");
await due(late, "ends_at", "1 hour");
await run();
assert.match((await schedule(late)).reason, /already passed/);
const { id: gone } = await plan(other, "2099-02-01T10:00");
await due(gone, "starts_at");
await asOwner(() => db.query("update events.events set deleted_at = now() where id = $1", [quiet]));
await run();
assert.match((await schedule(gone)).reason, /deleted/);

// One that fails is tried again, then shown; the others that are due still run.
const [bad, good] = [await make(), await make()];
const next = async (id) => (await plan((await rpc("save_event_version", { p_event: id, p_name: "", p_patch: { columns: { name: "Next" } } })).id, "2099-01-01T10:00")).id;
const [badId, goodId] = [await next(bad), await next(good)];
await due(badId, "starts_at", "2 minutes");
await due(goodId, "starts_at");
await asOwner(() => db.exec(`create function events.trip() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$;
  create trigger a_trip before update on events.events for each row when (new.id = '${bad}') execute function events.trip();`));
assert.equal(await run(), 1);
assert.equal((await schedule(badId)).state, "waiting");
assert.equal((await now(good)).name, "Next");
await due(badId, "starts_at", "11 minutes");
await run();
assert.equal((await schedule(badId)).state, "refused");
await asOwner(() => db.exec("drop trigger a_trip on events.events"));
// What the scheduler set for one version doesn't stick to the next save.
await rename(good, "By hand");
assert.equal((await versions(good)).at(-1).source, "edit");

// A checklist survives a version going live, and still guards publishing.
const checked = await make({ status: "Draft", metadata: { tickets: [GA], draftCheck: { version: 1, final: "open", items: [] } } });
await rename(checked, "Draft Two");
await live((await versions(checked))[0].id);
assert.equal((await now(checked)).metadata.draftCheck.final, "open");
await assert.rejects(db.query("update events.events set status = 'On Sale' where id = $1", [checked]), (e) => e.code === "DC001");

// Files still shown by a version, by the event, or by a copy's version.
const pictured = await make({ cover_url: "https://x.test/products/events/1/old.png" });
await db.query("update events.events set cover_url = 'https://x.test/products/events/1/new.png' where id = $1", [pictured]);
const inUse = (path) => rpc("event_file_in_use", { p_event: pictured, p_path: path });
assert.deepEqual([await inUse("events/1/old.png"), await inUse("events/1/new.png"), await inUse("events/1/none.png"), await inUse("")], [true, true, false, false]);
const reused = await make({ metadata: { guests: [{ id: "g", image: "https://x.test/products/events/1/guest.png" }], draftCheck: { final: "open", items: [], from: { events: [pictured] } } }, status: "Draft" });
await merge(reused, { guests: [] });
assert.equal(await inUse("events/1/guest.png"), true);

// Another project's versions can't be seen or used, and a visitor gets nothing at all.
const foreign = await make({ metadata: { tickets: [GA] } }, THEIRS);
await asOwner(() => db.query("update events.events set name = 'Theirs' where id = $1", [foreign]));
const [theirs] = await versions(foreign);
assert.equal((await rows("select id from events.event_versions where event_id = $1", [foreign])).length, 0);
assert.equal(await rpc("event_version_list", { p_event: foreign }), null);
assert.equal(await detail(theirs.id), null);
for (const [name, args] of [["make_event_version_live", { p_seen: theirs.mark }], ["duplicate_event_version", {}], ["delete_event_version", {}], ["schedule_event_version", { p_seen: theirs.mark, p_starts: "2099-01-01T10:00" }]]) {
  assert.deepEqual(await rpc(name, { p_version: theirs.id, ...args }), { missing: true }, name);
}
assert.deepEqual(await rpc("save_event_version", { p_event: foreign }), { missing: true });
assert.equal((await db.query("update events.event_versions set name = 'x' where id = $1", [theirs.id])).affectedRows, 0);
for (const name of ["run_event_version_schedules()", `add_event_version('${gala}', '${MINE}', 'edit', '', '{}', null)`]) {
  await assert.rejects(db.query(`select events.${name}`), (e) => e.code === "42501", name);
}
await be("");
await db.exec("reset role; set role anon");
assert.ok((await rows("select id from events.events where id = $1", [gala])).length);
for (const sql of ["select * from events.event_versions", "select * from events.event_version_schedules", `select events.event_version_list('${gala}')`, `select events.event_version_detail('${kept.id}')`, `select events.make_event_version_live('${kept.id}', '')`]) {
  await assert.rejects(db.query(sql), (e) => e.code === "42501", sql);
}

// Links to a page before it's published, and to one version. They need the public shape of an event, which reads ticket types.
{
  await db.exec("reset role");
  const [shareUp, shareDown] = await parts("20270101120000_event_page_shares.sql");
  const pages = await read("20261223150000_public_event_pages.sql");
  await db.exec(`
    create table if not exists events.ticketing_records (id uuid primary key default gen_random_uuid(), module text, config jsonb not null default '{}', deleted_at timestamptz);
    alter table events.events add column if not exists series_id uuid, add column if not exists created_at timestamptz not null default now();`);
  await db.exec([real(pages, "public_event_json"), real(pages, "event_page_lock")].join("\n"));
  const recordBefore = (await one("select prosrc from pg_proc where proname = 'record_event_version'")).prosrc;
  await db.exec(shareUp);
  await db.exec(shareUp);
  await be(ME);
  await db.exec("set role authenticated");
  const draft = await make({ status: "Draft", metadata: { description: "First words", accessCodes: [{ code: "SECRET", ticketIds: ["t1"] }] } });
  await merge(draft, { description: "Second words" });
  const [early] = await versions(draft);
  const share = (event, version = null) => rpc("share_event_page", { p_event: event, p_version: version });
  const look = (token) => asAnon(() => rpc("shared_event_page", { p_token: token }));
  const asAnon = async (work) => {
    await db.exec("reset role; set role anon");
    const out = await work();
    await db.exec("reset role; set role authenticated");
    return out;
  };
  const link = await share(draft);
  assert.match(link.token, /^[0-9a-f]{64}$/);
  assert.deepEqual(await share(draft), link);
  const old = await share(draft, early.id);
  assert.notEqual(old.token, link.token);
  const seen = await look(link.token);
  assert.deepEqual([seen.event.name, seen.event.metadata.description, seen.version, seen.published], ["Gala", "Second words", null, false]);
  assert.equal(JSON.stringify(seen).includes("SECRET"), false);
  const seenOld = await look(old.token);
  assert.deepEqual([seenOld.event.metadata.description, seenOld.version], ["First words", 1]);
  // The event's link follows it, and says when the real page is open.
  await merge(draft, { description: "Third words" });
  await db.query("update events.events set status = 'On Sale' where id = $1", [draft]);
  assert.deepEqual([(await look(link.token)).event.metadata.description, (await look(link.token)).published], ["Third words", true]);
  await db.query("update events.events set visibility = 'Private' where id = $1", [draft]);
  assert.equal((await look(link.token)).published, false);
  // A shared version is never written over or cleared away.
  const last = (await versions(draft)).at(-1);
  const shared = await share(draft, last.id);
  await merge(draft, { description: "Fourth words" });
  assert.equal((await look(shared.token)).event.metadata.description, "Third words");
  for (let i = 0; i < 55; i += 1) {
    await older(draft, 11);
    await merge(draft, { description: `Words ${i}` });
  }
  assert.equal((await look(shared.token)).event.metadata.description, "Third words");
  // Only members make, see and stop links, and only for their own event and its versions.
  assert.deepEqual(await share(foreign), { missing: true });
  assert.deepEqual(await share(draft, theirs.id), { missing: true });
  assert.equal((await rows("select id from events.event_page_shares")).length, 3);
  await asAnon(async () => {
    for (const sql of ["select * from events.event_page_shares", `select events.share_event_page('${draft}')`]) await assert.rejects(db.query(sql), (e) => e.code === "42501", sql);
  });
  await asOwner(() => db.query("update events.event_page_shares set project_id = $1 where token = $2", [THEIRS, old.token]));
  assert.equal((await db.query("delete from events.event_page_shares where token = $1", [old.token])).affectedRows, 0);
  assert.equal((await db.query("delete from events.event_page_shares where token = $1", [link.token])).affectedRows, 1);
  assert.equal(await look(link.token), null);
  assert.equal(await look("nothing"), null);
  await rpc("delete_event_version", { p_version: last.id });
  assert.equal(await look(shared.token), null);
  await db.exec("reset role");
  await db.exec(shareDown);
  assert.equal((await one("select prosrc from pg_proc where proname = 'record_event_version'")).prosrc, recordBefore);
}

// The assistant's pictures: saved with the event, kept as a version, and taken back.
{
  await db.exec("reset role");
  const [pictureUp, pictureDown] = await parts("20270101130000_agent_pictures.sql");
  const before = (await one("select prosrc from pg_proc where proname = 'agent_save'")).prosrc;
  await db.exec(pictureUp);
  await db.exec(pictureUp);
  await be(ME);
  await db.exec("set role authenticated");
  const event = await make({ status: "Draft" });
  const put = (seen, next) => rpc("agent_save", { p_event: event, p_seen: { columns: seen }, p_next: { columns: next } });
  const first = await put({ cover_url: null, gallery: [] }, { cover_url: "https://files.example/a.jpg", gallery: ["https://files.example/b.jpg"] });
  assert.deepEqual([first.row.cover_url, first.row.gallery], ["https://files.example/a.jpg", ["https://files.example/b.jpg"]]);
  assert.deepEqual(await put({ cover_url: null }, { cover_url: "https://files.example/c.jpg" }), { conflict: true });
  const named = await put({}, { name: "Renamed" });
  assert.deepEqual([named.row.cover_url, named.row.gallery.length], ["https://files.example/a.jpg", 1]);
  const back = await put({ cover_url: "https://files.example/a.jpg" }, { cover_url: null, gallery: null });
  assert.deepEqual([back.row.cover_url, back.row.gallery.length], [null, 1]);
  await db.exec("reset role");
  await db.exec(pictureDown);
  assert.equal((await one("select prosrc from pg_proc where proname = 'agent_save'")).prosrc, before);
}

// Taken out and put back: agent_save is what it was, and nothing is left behind.
await db.exec("reset role");
const agentSave = () => one("select prosrc from pg_proc where proname = 'agent_save'");
await db.exec(down);
assert.equal((await one("select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'events' and c.relname like 'event_version%'")).n, 0);
const { prosrc } = await agentSave();
await db.exec(agentUp);
assert.equal((await agentSave()).prosrc, prosrc);
await db.query("update events.events set name = 'Still saves' where id = $1", [good]);
await db.exec(up);
await db.exec(down);
await db.exec(down);
console.log("Event versions: all checks passed.");
