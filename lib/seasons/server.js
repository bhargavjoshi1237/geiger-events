import { formatMoney, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { formatDate } from "@/components/internal/screens/events/sample_data";
import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { sendSuiteEmail } from "@/lib/email/client";
import { eventCurrency } from "@/lib/events/currencies";
import { anyBlocked } from "@/lib/events/page_access/blocked";
import { hasStock, releaseProblem } from "@/lib/events/sale_checks";
import { getSaleEvent } from "@/lib/events/sale_event";
import { underLimit } from "@/lib/net/public_limit";
import { notifyTicketSold } from "@/lib/notifications/server";
import { buyerLimitProblem } from "@/lib/orders/buyer_limit";
import { openCheckout } from "@/lib/pay/open_checkout";
import { returnPayment } from "@/lib/pay/return_payment";
import { saleChannel } from "@/lib/pay/server";
import { checkLoneSeats } from "@/lib/seating/lone_seats";
import { seatSummary } from "@/lib/seating/seat_labels";
import { isOnSale } from "@/lib/seating/seat_rules";
import { emailShell, escapeHtml as esc, paragraph } from "@/lib/sourcing/email";
import { storePaymentSnapshot } from "@/lib/stripe/fulfill-checkout";
import { adminClient } from "@/lib/supabase/admin";
import { heldSeats } from "@/lib/supabase/held_inventory";
import { selectAll } from "@/lib/supabase/select_all";
import { priceSeason, seasonClosed, seasonMap, splitSeason } from "./season";

// Server-only: what a season ticket sells, and selling it. One payment books an order at every event, or goes back whole.

const fail = (error, status = 400) => ({ error, status });
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);
const money = (amount, currency) => formatMoney(toMinorUnits(amount, currency), currency, "en-US");

// Stripe's page closes after 31 minutes, so a hold of 40 outlives any payment made on it.
const PAY_MS = 31 * 60_000;
const HOLD_MINUTES = 40;

const TAKEN = "Someone just took one of those seats at one of the events. Please pick again.";

async function rpc(name, args) {
  const { data, error } = await adminClient().rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

const toSeason = (row) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name || "Season ticket",
  description: row.description || "",
  eventIds: row.event_ids || [],
  percent: Number(row.percent) || 0,
  maxSeats: row.max_seats,
  status: row.status,
  opensAt: row.opens_at,
  closesAt: row.closes_at,
});

// { season, covered, closed }, or null when there is no such season ticket.
async function loadSeason(id) {
  const { data, error } = await adminClient().from("season_tickets").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`Load season ticket: ${error.message}`);
  if (!data) return null;
  const season = toSeason(data);
  const events = [];
  // A few at a time: each event is several reads.
  for (let i = 0; i < season.eventIds.length; i += 6) events.push(...(await Promise.all(season.eventIds.slice(i, i + 6).map(getSaleEvent))));
  // An event that was deleted, or moved to another project, isn't this organiser's to sell.
  const { covered } = splitSeason(events.filter((event) => event && event.projectId === season.projectId));
  return { season, covered, closed: seasonClosed(season, covered) };
}

// Where price levels are painted at each event: { [eventId]: marks }.
async function paintOf(covered) {
  const { data, error } = await selectAll(() =>
    adminClient().from("event_seat_levels").select("id, event_id, section_id, row_label, seat_id, level_id").in("event_id", covered.map((e) => e.id)).order("id"),
  );
  if (error) throw new Error(`Load price levels: ${error.message}`);
  const paint = {};
  for (const row of data) (paint[row.event_id] ??= []).push({ sectionId: row.section_id, rowLabel: row.row_label, seatId: row.seat_id, levelId: row.level_id });
  return paint;
}

async function rowsOf(seatIds) {
  const rows = new Map();
  for (let i = 0; i < seatIds.length; i += 200) {
    const { data, error } = await adminClient().from("seats").select("id, section_id, row_label").in("id", seatIds.slice(i, i + 200));
    if (error) throw new Error(`Load rows: ${error.message}`);
    for (const row of data) rows.set(row.id, { sectionId: row.section_id, rowLabel: row.row_label });
  }
  return rows;
}

// The areas without chairs. A season ticket is for a seat, so they aren't part of it.
async function standingOf(seatMapId) {
  const { data, error } = await adminClient().from("seat_map_sections").select("id").eq("seat_map_id", seatMapId).eq("kind", "ga");
  if (error) throw new Error(`Load sections: ${error.message}`);
  return new Set(data.map((row) => row.id));
}

const ids = (covered) => covered.map((event) => event.id);
const publicEvent = (event) => ({ id: event.id, name: event.name || "Event", date: formatDate(event.date), time: event.time || "", venue: [event.venue, event.city].filter(Boolean).join(", ") });

// What the public page shows. A draft doesn't exist for the public.
export async function publicSeason(id) {
  const found = await loadSeason(id);
  if (!found || found.season.status === "Draft") return null;
  const { season, covered, closed } = found;
  const base = {
    id: season.id,
    name: season.name,
    description: season.description,
    percent: season.percent,
    maxSeats: season.maxSeats,
    coverUrl: covered.find((event) => event.coverUrl)?.coverUrl || "",
    events: covered.map(publicEvent),
    closed,
  };
  if (closed) return base;
  const [paint, standing] = await Promise.all([paintOf(covered), standingOf(covered[0].seating.seatMapId)]);
  const rowOf = await rowsOf([...new Set(Object.values(paint).flat().map((m) => m.seatId).filter(Boolean))]);
  const map = seasonMap({ covered, paint, percent: season.percent, maxSeats: season.maxSeats, rowOf, standing });
  return { ...base, currency: eventCurrency(covered[0]), mapEventId: covered[0].id, map };
}

export async function takenSeats(id, token) {
  const found = await loadSeason(id);
  if (!found || found.closed) return fail(found?.closed || "This season ticket doesn't exist.", 404);
  return { taken: await rpc("season_taken", { p_events: ids(found.covered), p_token: token }) };
}

export async function holdSeasonSeats(id, { token, seatIds }) {
  const found = await loadSeason(id);
  if (!found || found.closed) return fail(found?.closed || "This season ticket doesn't exist.", 404);
  const { season, covered } = found;
  if (seatIds.length > season.maxSeats) return fail(`You can buy up to ${season.maxSeats} seats with this season ticket.`, 409);
  return rpc("hold_season_seats", { p_events: ids(covered), p_seats: seatIds, p_token: token, p_minutes: Math.max(10, Number(covered[0].seating?.holdMinutes) || 10) });
}

// Lets go of the seats everywhere, at events that have left the season too.
export async function releaseSeasonSeats(id, token) {
  const { data, error } = await adminClient().from("season_tickets").select("event_ids").eq("id", id).maybeSingle();
  if (error) throw new Error(`Load season ticket: ${error.message}`);
  if (data) await rpc("release_season_seats", { p_events: data.event_ids, p_token: token });
  return { ok: true };
}

// Works the purchase out from what is saved and held right now. Nothing the browser says about prices is used.
async function prepare(id, token) {
  const found = await loadSeason(id);
  if (!found) return fail("This season ticket doesn't exist.", 404);
  const { season, covered, closed } = found;
  if (closed) return fail(closed, 409);
  const [paint, ...holds] = await Promise.all([paintOf(covered), ...covered.map((event) => heldSeats(event.id, token))]);
  if (holds.some((held) => !held)) return fail("Couldn't check your seats. Please try again.", 503);
  const key = (held) => held.map((seat) => seat.seatId).sort().join();
  const seats = holds[0];
  if (!seats.length || holds.some((held) => key(held) !== key(seats))) return fail("Your hold on these seats ran out. Please pick them again.", 409);
  if (seats.length > season.maxSeats) return fail(`You can buy up to ${season.maxSeats} seats with this season ticket.`, 409);
  if (!seats.every((seat) => isOnSale(seat) && !seat.standing && seat.seatMapId === covered[0].seating.seatMapId)) return fail("One of those seats isn't on sale. Please pick again.", 409);
  const price = priceSeason({ season, covered, paint, seats });
  if (!price) return fail("One of those seats isn't sold at every event. Please pick another.", 409);

  for (const event of covered) {
    const part = price.parts.find((p) => p.eventId === event.id);
    const lines = (part.lines || [{ ticketId: part.ticketId, name: part.ticket, qty: seats.length }]).map(({ ticketId, name, qty }) => ({ ticketId, name, qty }));
    if (releaseProblem(event, lines) || !hasStock(event, { qty: seats.length, lines })) return fail(`${event.name} doesn't have enough tickets left for these seats.`, 409);
    if (event.seating.noSingles) {
      const lone = await checkLoneSeats(event, seats.map((seat) => seat.seatId), token);
      if (lone) return lone;
    }
  }
  return { season, covered, price, seatIds: seats.map((seat) => seat.seatId) };
}

const shown = ({ covered, price }) => {
  const major = (n) => fromMinorUnits(n, price.currency);
  const byEvent = new Map(price.parts.map((part) => [part.eventId, part]));
  return {
    currency: price.currency,
    events: covered.map((event) => ({ ...publicEvent(event), amount: major(byEvent.get(event.id).tickets) })),
    tickets: major(price.tickets),
    tax: major(price.tax),
    total: major(price.total),
    saved: major(price.saved),
  };
};

export async function quoteSeason(id, token) {
  const buying = await prepare(id, token);
  return buying.error ? buying : shown(buying);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Books a free season at once, or returns the page to pay on.
export async function buySeason(id, { token, name, email, shownTotal, returnUrl }) {
  const buyer = { name: String(name || "").trim().slice(0, 120), email: String(email || "").trim().toLowerCase() };
  if (!buyer.name) return fail("Enter your name.");
  if (!EMAIL.test(buyer.email) || buyer.email.length > 254) return fail("Enter a valid email address.");
  const buying = await prepare(id, token);
  if (buying.error) return buying;
  const { season, covered, price, seatIds } = buying;
  const total = fromMinorUnits(price.total, price.currency);
  if (toMinorUnits(Number(shownTotal) || 0, price.currency) !== price.total) return fail("The price has changed. Please check the new price.", 409);
  if (await anyBlocked(season.projectId, [buyer.email])) return fail("This email address can't buy this season ticket. Contact the organiser.", 403);
  for (const event of covered) {
    const limit = await buyerLimitProblem(event, { email: buyer.email, qty: seatIds.length });
    if (limit) return fail(`${event.name}: ${limit}`, 409);
  }
  const route = price.total > 0 ? await saleChannel(season.projectId, "season tickets can't be bought online yet") : null;
  if (route?.error) return route;

  const hold = await rpc("hold_season_seats", { p_events: ids(covered), p_seats: seatIds, p_token: token, p_minutes: HOLD_MINUTES });
  if (hold.rejected.length) return fail(TAKEN, 409);

  const { data: row, error } = await adminClient()
    .from("season_orders")
    .insert({
      season_id: season.id,
      project_id: season.projectId,
      buyer_name: buyer.name,
      buyer_email: buyer.email,
      seat_ids: seatIds,
      plan: price.parts.map(({ tickets: _tickets, tax: _tax, total: _total, ...part }) => part),
      amount: total,
      currency: price.currency,
      session_token: token,
    })
    .select("*")
    .single();
  if (error) throw new Error(`Save season order: ${error.message}`);

  if (price.total > 0) {
    const back = new URL(returnUrl);
    back.searchParams.set("order", row.id);
    const seats = `${seatIds.length} ${seatIds.length === 1 ? "seat" : "seats"}, ${covered.length} events`;
    const url = await openCheckout({
      channel: route.channel,
      projectId: season.projectId,
      reference: covered[0].id,
      items: [
        { name: `${season.name} (${seats})`.slice(0, 250), amount: price.tickets, quantity: 1 },
        ...(price.tax > 0 ? [{ name: "Tax", amount: price.tax, quantity: 1 }] : []),
      ],
      currency: price.currency,
      successUrl: back.toString(),
      cancelUrl: returnUrl,
      email: buyer.email,
      expiresAt: Date.now() + PAY_MS,
      metadata: { kind: "season", seasonOrderId: row.id, eventId: covered[0].id },
    });
    return { url };
  }

  if ((await rpc("book_season_order", { p_order: row.id })) !== "booked") {
    await close(row.id);
    return fail(TAKEN, 409);
  }
  await tellBooked(row, season.name, `${SUITE_ORIGIN}${process.env.NEXT_PUBLIC_BASE_PATH || ""}`);
  return { done: true };
}

// How a purchase is getting on: "booking" until Stripe tells us it was paid, then "done" or "failed". Null when there is none.
export async function seasonOrderStatus(id, orderId) {
  const { data, error } = await adminClient().from("season_orders").select("status").eq("id", orderId).eq("season_id", id).maybeSingle();
  if (error) throw new Error(`Load season order: ${error.message}`);
  return data ? { status: data.status === "Booked" ? "done" : data.status === "Failed" ? "failed" : "booking" } : null;
}

async function close(orderId, fields = {}) {
  const { error } = await adminClient().from("season_orders").update({ status: "Failed", decided_at: new Date().toISOString(), ...fields }).eq("id", orderId).neq("status", "Booked");
  if (error) console.error("[seasons.close]", orderId, error.message);
}

async function tell(to, { subject, heading, body, cta, key }) {
  const res = await sendSuiteEmail({
    template: "events.season_ticket",
    to,
    subject,
    html: emailShell({ eyebrow: "Geiger Events · Season ticket", heading, body, cta, footer: "Sent by Geiger Events on behalf of the event organiser." }),
    idempotencyKey: key,
  });
  if (!res?.ok) console.error("[seasons.email]", key, res?.error || "not sent");
}

// One email with the ticket for every event, instead of an email per event.
async function tellBooked(row, name, base) {
  try {
    const { data: orders, error } = await adminClient()
      .from("event_orders")
      .select("id, event_id, event:events(name, event_date, event_time, venue, city)")
      .eq("metadata->season->>id", row.id);
    if (error) throw new Error(error.message);
    const seats = await adminClient().from("seats").select("row_label, seat_label, section:seat_map_sections(name)").in("id", row.seat_ids);
    if (seats.error) throw new Error(seats.error.message);
    const where = seatSummary(seats.data.map((s) => ({ section: s.section?.name || "", row: s.row_label || "", seat: s.seat_label || "" })));
    const tickets = orders
      .sort((a, b) => String(a.event?.event_date).localeCompare(String(b.event?.event_date)))
      .map(({ id, event }) => {
        const when = [formatDate(event?.event_date), event?.event_time, [event?.venue, event?.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
        return `<div style="margin:0 0 14px;padding:14px;border:1px solid #e5e7eb;border-radius:10px"><p style="margin:0 0 4px;font-size:14px;font-weight:600;color:#111827">${esc(event?.name || "Event")}</p><p style="margin:0 0 10px;font-size:13px;color:#6b7280">${esc(when)}</p><img src="${esc(`${base}/api/checkout/ticket/${id}/qr`)}" width="140" height="140" alt="Ticket code" style="display:block"></div>`;
      })
      .join("");
    await tell(row.buyer_email, {
      subject: `Your season ticket: ${name}`,
      heading: "Your season ticket is booked",
      body: [
        paragraph(esc(`Hi ${row.buyer_name || "there"}, you have ${where || "your seats"} at ${orders.length} events.`)),
        Number(row.amount) > 0 ? paragraph(esc(`You paid ${money(row.amount, row.currency)}.`)) : "",
        paragraph("Each event has its own ticket. Show the matching code at the door."),
        tickets,
      ].join(""),
      cta: { url: `${base}/members`, label: "See your tickets" },
      key: `season:${row.id}:booked`,
    });
  } catch (e) {
    console.error("[seasons.booked_email]", row.id, e);
  }
}

// The buyer paid: every event is booked, or the whole payment goes back. Safe to receive twice.
export async function settleSeason(session, { channel, confirm, base }) {
  const { data: row, error } = await adminClient().from("season_orders").select("*, season:season_tickets(name)").eq("id", session.metadata.seasonOrderId).maybeSingle();
  if (error) throw new Error(`Load season order: ${error.message}`);
  if (!row || !(await confirm(session, channel, { projectId: row.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  const name = row.season?.name || "Season ticket";
  const status = await rpc("book_season_order", { p_order: row.id, p_session: session.id, p_intent: intent });
  if (status === "booked" || status === "already") {
    const { data: orders, error: readError } = await adminClient().from("event_orders").select("id, event_id, quantity, stripe_session_id").eq("metadata->season->>id", row.id);
    if (readError) throw new Error(`Load season orders: ${readError.message}`);
    const paid = orders.find((order) => order.stripe_session_id === session.id);
    // Refunds read the account from this, so without it Stripe is asked to send the notice again.
    if (!paid || !(await storePaymentSnapshot(paid.id, session, { source: "webhook", channel }))) throw new Error(`Save season payment: ${row.id}`);
    await tellBooked(row, name, base);
    await notifyTicketSold({ eventId: paid.event_id, orderId: paid.id, buyerName: row.buyer_name, quantity: paid.quantity, ticketName: name });
    return { done: true };
  }
  // Throws when Stripe refuses, so the notice is sent again and the money isn't forgotten.
  await returnPayment(intent, channel, { kind: "season", seasonOrderId: row.id });
  await close(row.id, { returned_at: new Date().toISOString() });
  await tell(row.buyer_email, {
    subject: `Your season ticket wasn't booked: ${name}`,
    heading: "We couldn't book your season ticket",
    body: [
      paragraph("One of your seats was no longer free at one of the events, so nothing was booked."),
      paragraph(esc(`The ${money(row.amount, row.currency)} you paid is on its way back to your card.`)),
    ].join(""),
    cta: { url: `${base}/e/season/${row.season_id}`, label: "Pick other seats" },
    key: `season:${row.id}:returned:${intent}`,
  });
  return { returned: true };
}
