import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { undoChanges } from "../lib/agent/changes.js";
import { runCall } from "../lib/agent/run.js";
import { fakeAdmin, select } from "../lib/agent/testing/fake_event_db.js";

// An isolated PostgreSQL runtime; never connects to the configured Supabase.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const parts = async (name) => (await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8")).split("-- @up")[1].split("-- @down");
const [up, down] = await parts("20261230110000_agent_changes.sql");
const [draftCheckUp] = await parts("20261229100000_draft_check.sql");
// The existing guard for an event outside the row's project, without the tables it was first written for.
const [guardUp] = (await parts("20261108200000_event_project_guards.sql"))[0].split("drop trigger");

const MINE = "11111111-1111-4111-8111-111111111111";
const THEIRS = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";
const SESSION = "44444444-4444-4444-8444-444444444444";
const TURN = "55555555-5555-4555-8555-555555555555";

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema events; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select '${ME}'::uuid $$;
  create function events.can_access_project(target uuid) returns boolean language sql stable as $$ select target = '${MINE}'::uuid $$;
  create table events.events (
    id uuid primary key default gen_random_uuid(), project_id uuid, name text not null, status text not null default 'Draft', visibility text not null default 'Public',
    is_listable boolean not null default false, type text, event_date date, event_time text, timezone text, venue text, venue_id uuid, address text, city text,
    capacity integer not null default 0, sold integer not null default 0, organizer text, summary text, metadata jsonb not null default '{}', deleted_at timestamptz
  );
  alter table events.events enable row level security;
  create policy member_all on events.events for all to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
  create policy public_read on events.events for select to anon, authenticated using (true);
  grant usage on schema events, auth to anon, authenticated;
  grant select, insert, update on events.events to authenticated;
`);
await db.exec(draftCheckUp);
await db.exec(guardUp);
await db.exec(up);

const make = async (project, metadata = {}) =>
  (await db.query("insert into events.events (project_id, name, metadata) values ($1, 'Gala', $2) returning id", [project, metadata])).rows[0].id;
const event = await make(MINE, { tickets: [{ id: "t1", price: 25 }], description: "Old" });
const foreign = await make(THEIRS);
await db.exec("set role authenticated");

const save = async (id, seen, next, change = null, undone = []) =>
  (await db.query("select events.agent_save($1, $2, $3, $4, $5) as out", [id, seen, next, change && JSON.stringify(change), undone])).rows[0].out;
const change = (call_id) => ({ session_id: SESSION, turn: TURN, call_id, target: "basics", title: "Name", details: ["Name: Gala 2027"], section: "basics", before: [], after: [], content: "Saved." });

// A change and its record are written together, and only the named keys move.
const first = await save(event, { columns: { name: "Gala", event_date: null }, metadata: { description: "Old", faq: null } },
  { columns: { name: "Gala 2027", event_date: "2027-05-05", status: "On Sale", visibility: "Private" }, metadata: { description: null, faq: [{ id: "f1" }] } }, change("a"));
assert.equal(first.row.name, "Gala 2027");
assert.equal(first.row.event_date, "2027-05-05");
assert.equal(first.row.status, "Draft");
assert.equal(first.row.visibility, "Public");
assert.deepEqual(first.row.metadata, { tickets: [{ id: "t1", price: 25 }], faq: [{ id: "f1" }] });
assert.equal(first.change.user_id, ME);
assert.equal(first.change.project_id, MINE);
assert.equal(first.change.undone_at, null);

// The same call again is refused as a whole, so the event isn't changed twice.
await assert.rejects(save(event, {}, { columns: { name: "Twice" } }, change("a")), (e) => e.code === "23505");
assert.equal((await db.query("select name from events.events where id = $1", [event])).rows[0].name, "Gala 2027");

// Someone else's edit in between is a conflict, not an overwrite.
assert.deepEqual(await save(event, { columns: { name: "Gala" } }, { columns: { name: "Lost" } }, change("b")), { conflict: true });
assert.deepEqual(await save(event, { metadata: { tickets: [] } }, { metadata: { tickets: null } }), { conflict: true });

const undone = await save(event, { columns: { name: "Gala 2027" } }, { columns: { name: "Gala" } }, null, [first.change.id]);
assert.equal(undone.row.name, "Gala");
assert.equal(undone.change, null);
assert.ok((await db.query("select undone_at from events.agent_changes where id = $1", [first.change.id])).rows[0].undone_at);

// A draft's open checklist doesn't stop changes, and no change can take it away.
const draftCheck = { version: 1, final: "open", items: [{ id: "a", mark: "carried", state: "open", blocking: true, path: ["date"] }] };
const reused = await make(MINE, { draftCheck, tickets: [{ id: "t1", price: 25 }] });
const priced = await save(reused, { metadata: { tickets: [{ id: "t1", price: 25 }] } }, { columns: { event_date: "2027-06-01" }, metadata: { tickets: [{ id: "t1", price: 30 }] } }, change("d"));
assert.deepEqual(priced.row.metadata, { draftCheck, tickets: [{ id: "t1", price: 30 }] });
await assert.rejects(save(reused, {}, { metadata: { draftCheck: null } }), (e) => e.code === "DC001");
// A checklist is only added where there still is none.
assert.deepEqual(await save(reused, { metadata: { draftCheck: null } }, { metadata: { draftCheck: { version: 1, final: "open", items: [] } } }), { conflict: true });

// The assistant's own code against the real function: change, repeat, undo, and nothing left behind but the checklist.
const rowsOf = async (table) => (await db.query(`select to_jsonb(t) as row from events.${table} t`)).rows.map(({ row }) => row);
const agentDb = async () => {
  const tables = { events: await rowsOf("events"), agent_changes: await rowsOf("agent_changes"), ticketing_records: [], conference_records: [] };
  return {
    from: (table) => select(tables[table]),
    rpc: async (_name, args) => ({ data: await save(args.p_event, args.p_seen, args.p_next, args.p_change, args.p_undone), error: null }),
  };
};
const party = (await db.query(`insert into events.events (project_id, name, type, event_date, event_time, timezone, venue, venue_id, address, city, organizer, summary, metadata)
  values ($1, 'Party', 'In-person', '2027-05-05', '19:00', 'Europe/London', 'Old Mill', $1, '1 Mill Lane', 'Bath', '', null, $2) returning id`,
  [MINE, { tickets: [{ id: "t1", name: "Standard", price: 12.5, qty: 10, releases: [] }], map: { coords: { lat: 51.38, lng: -2.36 }, parking: "" } }])).rows[0].id;
const rowNow = async () => (await rowsOf("events")).find((row) => row.id === party);
const start = await rowNow();
const call = async (id, name, input) => {
  const scope = { projectId: MINE, eventId: party, allowed: { "events.event.edit": true }, db: await agentDb() };
  return runCall({}, { eventId: party, sessionId: SESSION, turn: TURN, call: { id, name, input } }, { forEvent: async () => scope, admin: fakeAdmin });
};
const steps = [
  ["p1", "update_basics", { date: "2027-06-12", venue: "Town Hall", summary: "A party." }],
  ["p2", "update_list", { id: "event.tickets", change: [{ id: "t1", price: 15 }], add: [{ name: "VIP", price: 40.5, qty: 5 }] }],
  ["p3", "update_settings", { id: "event.location", values: { doorsOpen: "18:30" } }],
  ["p4", "update_design", { layout: "poster", accent: "#0ea5e9" }],
  ["p5", "update_list", { id: "event.tickets", order: ["t1"], change: [{ id: "t1", description: "Entry" }] }],
];
const outcomes = [];
for (const step of steps) outcomes.push(await call(...step));
for (const outcome of outcomes) assert.ok(outcome.change && !outcome.isError, outcome.content);
const built = await rowNow();
assert.equal(built.event_date, "2027-06-12");
assert.equal(built.venue_id, null);
assert.deepEqual(built.metadata.tickets.map((ticket) => ticket.price), [15, 40.5]);
assert.deepEqual((await call(...steps[1])).change, outcomes[1].change);
assert.deepEqual(await rowNow(), built);
const back = await undoChanges({ db: await agentDb(), eventId: party }, { sessionId: SESSION, changeIds: outcomes.map((outcome) => outcome.change.id) });
assert.deepEqual(back.skipped, []);
const { draftCheck: added, ...metadata } = back.row.metadata;
assert.equal(added.final, "open");
assert.deepEqual({ ...back.row, metadata }, start);

// Another project's event can be read when public, never changed, and its changes never seen.
assert.deepEqual(await save(foreign, {}, { columns: { name: "Taken" } }, change("c")), { missing: true });
const add = (id, project, user) => db.query("insert into events.agent_changes (event_id, project_id, session_id, turn, call_id, user_id, target, title, before, after) values ($1, $2, $3, $4, $5, $6, 't', 't', '[]', '[]')", [id, project, SESSION, TURN, `x-${project}-${user}`, user]);
await assert.rejects(add(foreign, THEIRS, ME), (e) => e.code === "42501");
await assert.rejects(add(event, MINE, THEIRS), (e) => e.code === "42501");
// A change can't be filed under the person's own project for an event outside it.
await assert.rejects(add(foreign, MINE, ME), (e) => e.code === "23514");
await assert.rejects(db.query("update events.agent_changes set title = 'x'"), (e) => e.code === "42501");
await assert.rejects(db.query("delete from events.agent_changes"), (e) => e.code === "42501");
await db.exec("reset role");
await db.query("insert into events.agent_changes (event_id, project_id, session_id, turn, call_id, target, title, before, after) values ($1, $2, $3, $4, 'z', 't', 't', '[]', '[]')", [foreign, THEIRS, SESSION, TURN]);
await db.exec("set role authenticated");
assert.equal((await db.query("select count(*)::int as n from events.agent_changes")).rows[0].n, 7);
await db.exec("reset role; set role anon");
await assert.rejects(db.query("select * from events.agent_changes"), (e) => e.code === "42501");
await assert.rejects(db.query("select events.agent_save($1, '{}', '{}')", [event]), (e) => e.code === "42501");

await db.exec("reset role");
await db.exec(down);
await db.exec(up);
await db.exec(up);
console.log("Agent changes: all checks passed.");
