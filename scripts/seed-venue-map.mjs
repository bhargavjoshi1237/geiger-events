// Adds a seat map traced from a venue's own plan (scripts/data/<name>.json) to a venue that's already in the database.
// It only ever adds: one map, its sections and chairs, in one transaction. A map that's already there is left alone, and no event is changed.
//   node scripts/seed-venue-map.mjs <name> [--dry-run]

import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import dotenv from "dotenv";

const root = path.resolve(import.meta.dirname, "..");
const { generateSeats } = await import(pathToFileURL(path.join(root, "lib/seating/generate.js")).href);

const CHUNK = 4000;

// Everything the map will hold, worked out and checked before the database is touched.
function build(plan) {
  const seats = plan.sections.map((section) => generateSeats(section, plan.aspect));
  plan.sections.forEach((section, i) => {
    const labels = new Set(seats[i].map((seat) => `${seat.rowLabel}|${seat.seatLabel}`));
    if (!seats[i].length || labels.size !== seats[i].length) throw new Error(`section ${section.name} has no chairs, or two with the same label`);
    if (seats[i].length !== section.layout.plan.seats) throw new Error(`section ${section.name}: ${seats[i].length} chairs, its plan says ${section.layout.plan.seats}`);
  });
  if (new Set(plan.sections.map((section) => section.name)).size !== plan.sections.length) throw new Error("two sections share a name");
  return seats;
}

async function save(client, plan, seats) {
  const { rows: [venue] } = await client.query("select name, project_id from events.venues where id = $1 and deleted_at is null", [plan.venueId]);
  if (!venue) throw new Error("the venue isn't in this database");
  const { rows: known } = await client.query("select name from events.seat_maps where id = $1", [plan.mapId]);
  if (known.length) throw new Error(`"${known[0].name}" is already there; nothing was changed`);

  await client.query(
    `insert into events.seat_maps (id, project_id, venue_id, name, status, config, metadata) values ($1, $2, $3, $4, 'Active', $5, $6)`,
    [plan.mapId, venue.project_id, plan.venueId, plan.name, { aspect: plan.aspect, field: plan.field, decor: plan.decor }, { note: plan.note }],
  );

  const chairs = [];
  for (const [i, s] of plan.sections.entries()) {
    const { rows: [{ id }] } = await client.query(
      `insert into events.seat_map_sections (seat_map_id, name, kind, x, y, width, height, rotation, layout, sort_order)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [plan.mapId, s.name, s.kind, s.x, s.y, s.width, s.height, s.rotation, s.layout, i],
    );
    chairs.push(...seats[i].map((seat) => ({ ...seat, sectionId: id })));
  }

  for (let i = 0; i < chairs.length; i += CHUNK) {
    const part = chairs.slice(i, i + CHUNK);
    await client.query(
      `insert into events.seats (seat_map_id, section_id, row_label, seat_label, x, y)
       select $1, * from unnest($2::uuid[], $3::text[], $4::text[], $5::numeric[], $6::numeric[])`,
      [plan.mapId, ...["sectionId", "rowLabel", "seatLabel", "x", "y"].map((key) => part.map((seat) => seat[key]))],
    );
  }

  const { rows: [saved] } = await client.query(
    `select (select count(*)::int from events.seat_map_sections where seat_map_id = $1) as sections,
            (select count(*)::int from events.seats where seat_map_id = $1) as seats`,
    [plan.mapId],
  );
  if (saved.sections !== plan.sections.length || saved.seats !== chairs.length) throw new Error(`saved ${JSON.stringify(saved)}, expected ${chairs.length} seats`);
  return `${venue.name}: "${plan.name}", ${saved.sections} sections, ${saved.seats} seats`;
}

async function main([name, flag]) {
  if (!/^[a-z0-9-]+$/.test(name ?? "")) throw new Error("usage: node scripts/seed-venue-map.mjs <name> [--dry-run]");
  const plan = JSON.parse(await readFile(path.join(root, "scripts/data", `${name}.json`), "utf8"));
  const seats = build(plan);

  dotenv.config({ path: path.join(root, ".env"), quiet: true });
  const client = new pg.Client({ connectionString: process.env.STRING_URI });
  await client.connect();
  try {
    await client.query("begin");
    const done = await save(client, plan, seats);
    await client.query(flag === "--dry-run" ? "rollback" : "commit");
    console.log(flag === "--dry-run" ? `Would add ${done}` : `Added ${done}`);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

await main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
