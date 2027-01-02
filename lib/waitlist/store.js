import { adminClient } from "@/lib/supabase/admin";

const OPEN = ["waiting", "held", "taking", "offered"];
const COLUMNS = "*,registrations(name,email,status,deleted_at)";

const db = () => {
  const sb = adminClient();
  if (!sb) throw new Error("Service-role Supabase client is not configured.");
  return sb;
};

async function run(query, label) {
  const { data, error } = await query;
  if (error) throw Object.assign(new Error(`${label}: ${error.message}`), { code: error.code });
  return data;
}
const first = (data) => (Array.isArray(data) ? data[0] : data) ?? null;

// An entry with its guest beside it. `here` is false once they've left the list some other way.
function withGuest(row, places) {
  if (!row) return null;
  const { registrations: guest, ...entry } = row;
  return {
    ...entry,
    name: guest?.name || "",
    email: guest?.email || "",
    here: guest?.status === "Waitlisted" && !guest.deleted_at,
    place: places?.get(entry.registration_id) ?? null,
  };
}

async function placesInLine(eventId) {
  const rows = await run(db().rpc("waitlist_line", { p_event_id: eventId }), "Load the waiting list");
  return new Map((rows || []).map((row) => [row.registration_id, row.place]));
}

async function findBy(column, value) {
  if (!value) return null;
  const row = await run(db().from("waitlist_entries").select(COLUMNS).eq(column, value).maybeSingle(), "Load a waiting list place");
  return row ? withGuest(row, await placesInLine(row.event_id)) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const findEntry = async (id) => (UUID.test(id || "") ? findBy("id", id) : null);
export const findByToken = async (token) => (UUID.test(token || "") ? findBy("access_token", token) : null);

export const findByRegistration = async (id) => (UUID.test(id || "") ? findBy("registration_id", id) : null);

// Everyone still waiting for one event, in line order.
export async function openEntries(eventId) {
  const [rows, places] = await Promise.all([
    run(db().from("waitlist_entries").select(COLUMNS).eq("event_id", eventId).in("state", OPEN).limit(1000), "Load the waiting list"),
    placesInLine(eventId),
  ]);
  // Someone being charged has left the line already, so they come first.
  return rows.map((row) => withGuest(row, places)).sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
}

// Cards held through one of an organization's accounts, in all its projects. `channel` is the payment's `pay` value.
export async function heldThrough(organizationId, channel) {
  const projects = await run(db().schema("public").from("projects").select("id").eq("organization_id", organizationId), "Load projects");
  if (!projects.length) return [];
  const query = db().from("waitlist_entries").select(COLUMNS).eq("state", "held").eq("pay_channel", channel);
  const rows = await run(query.in("project_id", projects.map((project) => project.id)), "Load held cards");
  return rows.map((row) => withGuest(row));
}

// Whether anyone is waiting with a card, or would be promoted by themselves, so a sale has to let them go first.
export async function someoneIsFirst(event) {
  const rules = event.waitlistRules || {};
  if (rules.cardHolds !== true && rules.autoPromote !== true) return false;
  const states = rules.autoPromote === true ? ["held", "waiting"] : ["held"];
  const rows = await run(db().from("waitlist_entries").select("id").eq("event_id", event.id).in("state", states).limit(1), "Check the waiting list");
  return rows.length > 0;
}

// Resolves to null when the entry had already moved on from `from`.
export const updateEntry = (id, patch, from) =>
  run(db().from("waitlist_entries").update(patch).eq("id", id).eq("state", from).select("*").maybeSingle(), "Update a waiting list place");

export async function joinLine({ eventId, ticketId, ticketName, quantity, name, email }) {
  const args = { p_event_id: eventId, p_ticket_id: ticketId, p_ticket_name: ticketName, p_quantity: quantity, p_name: name, p_email: email };
  const row = first(await run(db().rpc("join_waitlist", args), "Join the waiting list"));
  return { entry: await findEntry(row.entry_id), created: row.created };
}

export const offerPlace = async (id, until) =>
  Boolean(await run(db().rpc("offer_waitlist_place", { p_entry_id: id, p_until: until.toISOString() }), "Offer a place"));

export const endOffer = async (id, state = "lapsed") =>
  Boolean(await run(db().rpc("end_waitlist_offer", { p_entry_id: id, p_state: state }), "End an offer"));

// { ok, orderId, sold, created }, or { full } when the place has gone, or { gone } when the guest has.
// `quote` is bookingQuote(): the order then records exactly that.
export async function bookEntry(id, { price, key, intent, quote = null }) {
  try {
    const args = { p_entry_id: id, p_price: price, p_key: key, p_intent: intent, ...(quote ? { p_quote: quote } : {}) };
    const row = first(await run(db().rpc("book_waitlist_entry", args), "Book from the waiting list"));
    return { ok: true, orderId: row.order_id, sold: row.sold, created: row.created };
  } catch (error) {
    if (/WAITLIST_SOLD_OUT/.test(error.message)) return { ok: false, full: true };
    if (/WAITLIST_GONE/.test(error.message)) return { ok: false, gone: true };
    throw error;
  }
}

export const unbookEntry = (id, key, note) =>
  run(db().rpc("unbook_waitlist_entry", { p_entry_id: id, p_key: key, p_note: note }), "Cancel a waiting list booking");

export async function leaveLine(id) {
  const row = await run(
    db().from("waitlist_entries").update({ state: "left", hold_until: null, offer_until: null }).eq("id", id).select("registration_id").maybeSingle(),
    "Leave the waiting list",
  );
  if (!row) return;
  await run(
    db().from("registrations").update({ status: "Cancelled", waitlist_position: null }).eq("id", row.registration_id).eq("status", "Waitlisted"),
    "Leave the waiting list",
  );
}

export async function dueEvents() {
  const rows = await run(db().rpc("waitlist_due"), "Check the waiting lists");
  return (rows || []).map((row) => (typeof row === "string" ? row : row.waitlist_due));
}

export const restockOrder = async (orderId, actor = "") =>
  Number(await run(db().rpc("restock_order", { p_order_id: orderId, p_actor: actor }), "Put tickets back on sale")) || 0;
