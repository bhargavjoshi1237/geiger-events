import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// An isolated PostgreSQL runtime; never connects to the configured Supabase.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const migration = await readFile(new URL("../supabase/migrations/20261230110000_agent_changes.sql", import.meta.url), "utf8");
const [up, down] = migration.split("-- @up")[1].split("-- @down");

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
    capacity integer not null default 0, organizer text, summary text, metadata jsonb not null default '{}', deleted_at timestamptz
  );
  alter table events.events enable row level security;
  create policy member_all on events.events for all to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
  create policy public_read on events.events for select to anon, authenticated using (true);
  grant usage on schema events, auth to anon, authenticated;
  grant select, insert, update on events.events to authenticated;
`);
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

// Another project's event can be read when public, never changed, and its changes never seen.
assert.deepEqual(await save(foreign, {}, { columns: { name: "Taken" } }, change("c")), { missing: true });
const add = (project, user) => db.query("insert into events.agent_changes (event_id, project_id, session_id, turn, call_id, user_id, target, title, before, after) values ($1, $2, $3, $4, $5, $6, 't', 't', '[]', '[]')", [event, project, SESSION, TURN, `x-${project}-${user}`, user]);
await assert.rejects(add(THEIRS, ME), (e) => e.code === "42501");
await assert.rejects(add(MINE, THEIRS), (e) => e.code === "42501");
await assert.rejects(db.query("update events.agent_changes set title = 'x'"), (e) => e.code === "42501");
await assert.rejects(db.query("delete from events.agent_changes"), (e) => e.code === "42501");
await db.exec("reset role");
await db.query("insert into events.agent_changes (event_id, project_id, session_id, turn, call_id, target, title, before, after) values ($1, $2, $3, $4, 'z', 't', 't', '[]', '[]')", [foreign, THEIRS, SESSION, TURN]);
await db.exec("set role authenticated");
assert.equal((await db.query("select count(*)::int as n from events.agent_changes")).rows[0].n, 1);
await db.exec("reset role; set role anon");
await assert.rejects(db.query("select * from events.agent_changes"), (e) => e.code === "42501");
await assert.rejects(db.query("select events.agent_save($1, '{}', '{}')", [event]), (e) => e.code === "42501");

await db.exec("reset role");
await db.exec(down);
await db.exec(up);
await db.exec(up);
console.log("Agent changes: all checks passed.");
