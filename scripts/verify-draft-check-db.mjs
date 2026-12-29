import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// An isolated PostgreSQL runtime; never connects to the configured Supabase.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const migration = await readFile(new URL("../supabase/migrations/20261229100000_draft_check.sql", import.meta.url), "utf8");
const [up, down] = migration.split("-- @up")[1].split("-- @down");

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema events;
  create table events.events (id uuid primary key default gen_random_uuid(), name text, status text default 'Draft', metadata jsonb not null default '{}');
  grant usage on schema events to authenticated;
  grant select, insert, update on events.events to authenticated;
`);
await db.exec(up);
await db.exec("set role authenticated");

const make = async (metadata) =>
  (await db.query("insert into events.events (name, metadata) values ('Gala', $1) returning id", [metadata])).rows[0].id;
const publish = (id, status = "On Sale") =>
  db.query("update events.events set status = $2 where id = $1 returning status, metadata", [id, status]);
const item = (patch) => ({ id: "a", mark: "carried", state: "open", blocking: true, ...patch });
const check = (items, final = "done") => ({ draftCheck: { version: 1, final, items } });

await assert.rejects(publish(await make(check([item()]))), (e) => e.code === "DC001");
await assert.rejects(publish(await make(check([item()])), "Scheduled"), (e) => e.code === "DC001");
await assert.rejects(publish(await make(check([item({ state: "done" })], "open"))), (e) => e.code === "DC001");
assert.equal((await publish(await make(check([item()])), "Ended")).rows[0].status, "Ended");
assert.equal((await publish(await make(check([item({ blocking: false })])))).rows[0].status, "On Sale");

const corrected = [item({ state: "done", changed: true }), item({ state: "done", changed: true, mark: "needed" }), item({ state: "done" })];
const done = (await publish(await make(check(corrected)))).rows[0];
assert.equal(done.metadata.firstPublished.corrected, 1);
assert.ok(Date.parse(done.metadata.firstPublished.at));

// Ordinary events publish as before and keep the first stamp when they go back and forth.
const plain = await make({ tickets: [] });
const first = (await publish(plain)).rows[0].metadata.firstPublished.at;
await publish(plain, "Draft");
assert.equal((await publish(plain)).rows[0].metadata.firstPublished.at, first);
assert.equal((await db.query("update events.events set name = 'Renamed' where id = $1 returning name", [plain])).rows[0].name, "Renamed");

await db.exec("reset role");
await db.exec(down);
assert.equal((await publish(await make(check([item()], "open")))).rows[0].status, "On Sale");
await db.exec(up);
await db.exec(up);
console.log("Draft check guard: all checks passed.");
