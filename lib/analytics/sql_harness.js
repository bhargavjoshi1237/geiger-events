import { pathToFileURL } from "node:url";

// The figures live in SQL, so their tests need a Postgres with the migrations applied. EVENTS_SQL_HARNESS names a module exporting
// open() -> { db, as }, U, PROJECT and OTHER_PROJECT; without it those tests are skipped. Test helper only.
export const harnessPath = process.env.EVENTS_SQL_HARNESS || "";

export async function openHarness() {
  const h = await import(pathToFileURL(harnessPath).href);
  const { db, as } = await h.open();
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (who, name, args = {}) => {
    const keys = Object.keys(args);
    const rows = await as(who, `select events.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as out`, keys.map((k) => (args[k] && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k])));
    return rows.error ? rows : rows[0].out;
  };
  const event = (fields = {}) => {
    const f = { name: "Event", status: "On Sale", event_date: "2026-12-30", event_time: "19:00", timezone: "Europe/London", capacity: 100, visibility: "Public", metadata: {}, project_id: h.PROJECT, ...fields };
    const keys = Object.keys(f);
    return one(`insert into events.events (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`, keys.map((k) => (k === "metadata" ? JSON.stringify(f[k]) : f[k]))).then((r) => r.id);
  };
  const order = (fields = {}) => {
    const f = { buyer_name: "Ana", buyer_email: "ana@example.test", ticket_name: "Standard", ticket_price: 0, quantity: 1, total: 0, status: "confirmed", metadata: {}, project_id: h.PROJECT, created_at: "2026-12-10T12:00:00Z", ...fields };
    const keys = Object.keys(f);
    return one(`insert into events.event_orders (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`, keys.map((k) => (["metadata", "stripe_payment_details"].includes(k) ? JSON.stringify(f[k]) : f[k]))).then((r) => r.id);
  };
  return { ...h, db, as, one, call, event, order };
}
