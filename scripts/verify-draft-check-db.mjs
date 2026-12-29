import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { blocksPublishing, confirmFacts } from "../lib/events/draft_check.js";

// An isolated PostgreSQL runtime; never connects to the configured Supabase.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const migration = await readFile(new URL("../supabase/migrations/20261229100000_draft_check.sql", import.meta.url), "utf8");
const [up, down] = migration.split("-- @up")[1].split("-- @down");

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema events;
  create table events.events (
    id uuid primary key default gen_random_uuid(), name text, status text not null default 'Draft',
    event_date date, event_time text, timezone text not null default 'Europe/London', venue text, sold integer not null default 0,
    metadata jsonb not null default '{}', deleted_at timestamptz
  );
  grant usage on schema events to authenticated;
  grant select, insert, update, delete on events.events to authenticated;
`);
await db.exec(up);
await db.exec("set role authenticated");

const GALA = { date: "2027-06-12", time: "19:00", venue: "Old Mill", tickets: [{ id: "t1", price: 12.5 }, { id: "t2", price: 0 }, { id: "t3" }] };
const make = async (metadata, { status = "Draft", sold = 0 } = {}) =>
  (await db.query("insert into events.events (name, status, sold, event_date, event_time, venue, metadata) values ('Gala', $1, $2, $3, $4, $5, $6) returning id",
    [status, sold, GALA.date, GALA.time, GALA.venue, { tickets: GALA.tickets, ...metadata }])).rows[0].id;
const publish = (id, status = "On Sale") =>
  db.query("update events.events set status = $2 where id = $1 returning status, metadata", [id, status]);
const setMeta = (id, metadata) =>
  db.query("update events.events set metadata = $2 where id = $1 returning metadata", [id, metadata]);
const refused = (write) => assert.rejects(write, (e) => e.code === "DC001");
const item = (patch) => ({ id: "a", mark: "carried", state: "open", blocking: true, ...patch });
const check = (items) => ({ draftCheck: { version: 1, final: "open", items } });
const confirmed = (items, event = GALA) => ({ draftCheck: confirmFacts(check(items).draftCheck, event) });

// Open items or no final look keep a draft a draft, whichever status is tried.
for (const status of ["On Sale", "Scheduled", "Ended", "Cancelled"]) await refused(publish(await make(confirmed([item()])), status));
await refused(publish(await make(check([item({ state: "done" })]))));
await refused(publish(await make({ draftCheck: { version: 1, final: "done", items: [] } })));
assert.equal((await publish(await make(confirmed([item({ blocking: false })])))).rows[0].status, "On Sale");

// Ended first and On Sale after doesn't get around it.
const sideways = await make(check([item()]));
await refused(publish(sideways, "Ended"));
await refused(publish(sideways, "On Sale"));

// An event can't be created outside Draft with an open checklist either.
await refused(make(confirmed([item()]), { status: "On Sale" }));
await make(confirmed([item({ state: "done" })]), { status: "On Sale" });

// A draft's checklist can't be dropped, emptied or made optional, on its own or together with the status.
const kept = await make(check([item(), item({ id: "b", state: "done" })]));
await refused(setMeta(kept, {}));
await refused(setMeta(kept, { draftCheck: null }));
await refused(setMeta(kept, confirmed([])));
await refused(setMeta(kept, confirmed([item({ state: "done" })])));
await refused(setMeta(kept, confirmed([item({ blocking: false }), item({ id: "b" })])));
await refused(db.query("update events.events set status = 'On Sale', metadata = metadata - 'draftCheck' where id = $1", [kept]));
await refused(setMeta(await make(check([])), {}));

// Answering, adding items and confirming go through, and then it publishes.
await setMeta(kept, { tickets: GALA.tickets, ...check([item({ state: "done" }), item({ id: "b", state: "done" }), item({ id: "c" })]) });
await setMeta(kept, { tickets: GALA.tickets, ...confirmed(["a", "b", "c"].map((id) => item({ id, state: "done" }))) });
assert.equal((await publish(kept)).rows[0].status, "On Sale");

// What was confirmed has to be what gets published, even when both change in one write.
for (const change of ["event_date = '2027-06-13'", "event_time = null", "venue = 'Town Hall'", "timezone = 'Europe/Berlin'", "metadata = jsonb_set(metadata, '{tickets,0,price}', '13')", `metadata = metadata || '{"payments":{"currency":"EUR"}}'`]) {
  const id = await make(confirmed([item({ state: "done" })]));
  await refused(db.query(`update events.events set ${change}, status = 'On Sale' where id = $1`, [id]));
  await db.query(`update events.events set ${change} where id = $1`, [id]);
  await refused(publish(id));
}
// Once it has been published, a new price doesn't lock its status.
await db.query("update events.events set venue = 'Town Hall' where id = $1", [kept]);
assert.equal((await publish(kept, "Sold out")).rows[0].status, "Sold out");
// An answer that arrives just after publishing can't lock the live event either.
await setMeta(kept, { tickets: GALA.tickets, ...check([item()]) });
for (const status of ["On Sale", "Sold out"]) assert.equal((await publish(kept, status)).rows[0].status, status);
await setMeta(kept, { tickets: GALA.tickets, ...confirmed([item({ state: "done" })]) });
// Back in Draft it needs a new final look.
await publish(kept, "Draft");
await refused(publish(kept));

// The app and the database agree on what was confirmed, also with nothing filled in.
const bare = (await db.query("insert into events.events (event_time, venue, metadata) values ('', '', $1) returning id", [confirmed([], {})])).rows[0].id;
assert.equal(blocksPublishing(confirmed([], {}).draftCheck, { date: "", time: "", venue: "" }), false);
assert.equal((await publish(bare)).rows[0].status, "On Sale");

// Discarding a draft always works.
const discarded = await make(check([item()]));
await db.query("update events.events set deleted_at = now() where id = $1", [discarded]);
assert.equal((await db.query("delete from events.events where id = $1 returning id", [discarded])).rows.length, 1);

const corrected = [item({ state: "done", changed: true }), item({ id: "b", state: "done", changed: true, mark: "needed" }), item({ id: "c", state: "done" })];
const done = (await publish(await make(confirmed(corrected)))).rows[0];
assert.equal(done.metadata.firstPublished.corrected, 1);
assert.ok(Date.parse(done.metadata.firstPublished.at));

// Ordinary events publish, save and move around as before, and keep the first stamp.
const plain = await make({ faq: [] });
const first = (await publish(plain)).rows[0].metadata.firstPublished.at;
await publish(plain, "Draft");
assert.equal((await publish(plain)).rows[0].metadata.firstPublished.at, first);
assert.equal((await db.query("update events.events set name = 'Renamed' where id = $1 returning name", [plain])).rows[0].name, "Renamed");
assert.deepEqual((await setMeta(plain, {})).rows[0].metadata, {});
for (const status of ["Ended", "Cancelled", "On Sale", "Sold out", "Draft"]) assert.equal((await publish(plain, status)).rows[0].status, status);
assert.equal((await publish(await make({}), "Ended")).rows[0].metadata.firstPublished, undefined);
// An event that has already sold was published before stamps existed.
assert.equal((await publish(await make({}, { sold: 3 }))).rows[0].metadata.firstPublished, undefined);

await db.exec("reset role");
await db.exec(down);
assert.equal((await publish(await make(check([item()])))).rows[0].status, "On Sale");
await db.exec(up);
await db.exec(up);
console.log("Draft check guard: all checks passed.");
