import { formatMoney, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { sendSuiteEmail } from "@/lib/email/client";
import { eventCurrency } from "@/lib/events/currencies";
import { accessProblem, releaseProblem, salesClosed } from "@/lib/events/sale_checks";
import { seatChangePass } from "@/lib/events/waiting_room_server";
import { computeTax } from "@/lib/events/tax";
import { ticketRulesProblem } from "@/lib/events/ticket_rules";
import { underLimit } from "@/lib/net/public_limit";
import { payerOf } from "@/lib/orders/buyer_terms";
import { refundOrder } from "@/lib/orders/refund";
import { memberOrder } from "@/lib/orders/transfers";
import { openCheckout } from "@/lib/pay/open_checkout";
import { returnPayment } from "@/lib/pay/return_payment";
import { saleChannel } from "@/lib/pay/server";
import { eventLevels, seatPricing } from "@/lib/seating/levels";
import { checkLoneSeats } from "@/lib/seating/lone_seats";
import { movesText, planSeatChange, seatChangeTerms, taxAfter } from "@/lib/seating/seat_change";
import { seatSummary } from "@/lib/seating/seat_labels";
import { isOnSale } from "@/lib/seating/seat_rules";
import { emailShell, escapeHtml as esc, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";
import { heldSeats, sectionPaint } from "@/lib/supabase/held_inventory";

// Buyers moving to other seats themselves. A dearer seat is paid for on Stripe first; the seats are held meanwhile and only then change hands.

const table = () => adminClient().from("seat_changes");
const fail = (error, status = 400) => ({ error, status });
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);
const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;
const money = (amount, currency) => formatMoney(toMinorUnits(amount, currency), currency, "en-US");

// Stripe's page closes after 31 minutes, so a hold of 40 outlives any payment made on it.
const PAY_MS = 31 * 60_000;
const HOLD_MINUTES = 40;

const REFUSED = {
  over: "This seat change was replaced by a newer one.",
  closed: "This order was cancelled or refunded, so its seats can't be changed.",
  checked_in: "This ticket has already been used at the door, so its seats can't be changed.",
  changed: "This order has changed in the meantime. Please start again.",
  taken: "Someone just took one of those seats. Please pick again.",
  sold_out: "There are no tickets left for one of those seats. Please pick another.",
};

const SEAT = "id, section_id, seat_map_id, row_label, seat_label, kind, active, section:seat_map_sections(name, kind)";
const labelOf = (seat) => seatSummary([{ section: seat?.section?.name || "", row: seat?.row_label || "", seat: seat?.seat_label || "" }]) || "Seat";

// The chairs on an order that a buyer paid for.
async function orderSeats(orderId) {
  const { data, error } = await adminClient()
    .from("seat_assignments")
    .select(`id, seat_id, ticket_id, price, seat:seats(${SEAT})`)
    .eq("order_id", orderId)
    .eq("status", "sold")
    .is("released_at", null)
    .order("id");
  if (error) throw new Error(`Load seats: ${error.message}`);
  return data.filter((row) => row.seat).map((row) => ({ assignmentId: row.id, seatId: row.seat_id, label: labelOf(row.seat), ticketId: row.ticket_id, paid: Number(row.price) || 0 }));
}

// Why these seats are tied down right now, or "".
async function lockedReason(orderId) {
  const [door, transfer] = await Promise.all([
    adminClient().from("checkin_attendance").select("id").eq("order_id", orderId).is("deleted_at", null).limit(1),
    adminClient().from("ticket_transfers").select("id").eq("order_id", orderId).in("status", ["Offered", "Pending"]).limit(1),
  ]);
  if (door.error) throw new Error(`Load check-in: ${door.error.message}`);
  if (transfer.error) throw new Error(`Load transfer: ${transfer.error.message}`);
  if (door.data.length) return REFUSED.checked_in;
  return transfer.data.length ? "You're transferring this order. Cancel the transfer to change its seats." : "";
}

// Ticket types a buyer could move to right now. One that needs a code or isn't on sale stays out, unless their seat has it already.
function openTickets(event, ownIds) {
  return (event.tickets || []).filter((t) => {
    const id = String(t.id);
    if (ownIds.includes(id)) return true;
    const line = [{ ticketId: id, name: t.name || "Ticket", qty: 1 }];
    return !accessProblem(event, [id], "") && !ticketRulesProblem(event, line, new Date(), { limits: false }) && !releaseProblem(event, line);
  });
}

// What the portal needs to offer a seat change on one order, or null when it isn't this member's.
export async function seatChangeOptions(email, orderId) {
  const found = await memberOrder(email, orderId);
  if (!found) return null;
  const { order, event } = found;
  const terms = seatChangeTerms(event, order);
  if (!terms.allowed) return terms;
  const seats = await orderSeats(order.id);
  if (!seats.length) return { allowed: false, reason: "" };
  const locked = await lockedReason(order.id);
  if (locked) return { allowed: false, reason: locked };
  const own = [...new Set(seats.map((s) => String(s.ticketId || order.metadata?.tierId || "")))];
  const { seatMapId, sectionTiers = {}, levels = [], mode, holdMinutes, noSingles, seatView } = event.seating;
  return {
    allowed: true,
    reason: "",
    needsPass: Boolean(event.waitingRoom?.enabled),
    cheaper: terms.cheaper,
    currency: order.metadata?.currency || eventCurrency(event),
    seats: seats.map(({ assignmentId, label, ticketId, paid }) => ({ id: assignmentId, label, ticketId: String(ticketId || order.metadata?.tierId || ""), paid })),
    event: {
      id: event.id,
      name: event.name,
      coverUrl: event.coverUrl || "",
      payments: { currency: eventCurrency(event) },
      seating: { seatMapId, sectionTiers, levels, mode, holdMinutes, noSingles, seatView },
      tickets: openTickets(event, own).map(({ id, name, price }) => ({ id, name, price })),
    },
  };
}

// A pass for the buyer's browser to hold other seats, needed only while the sale has a waiting room.
export async function openSeatChange({ member, orderId }) {
  const found = await memberOrder(member.email, orderId);
  if (!found) return fail("Order not found.", 404);
  const terms = seatChangeTerms(found.event, found.order);
  if (!terms.allowed) return fail(terms.reason, 409);
  if (!(await underLimit(adminClient(), `seat-change-open:${member.id}`, 30, 3600))) return fail("You've tried this many times in the last hour. Please try again later.", 429);
  return { pass: await seatChangePass(found.event.id) };
}

// How a paid change is getting on: "moving" until Stripe tells us it was paid, then "done" or "failed". Null when it isn't this member's.
export async function seatChangeStatus(email, orderId, changeId) {
  if (!(await memberOrder(email, orderId))) return null;
  const { data, error } = await table().select("status").eq("id", changeId).eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(`Load seat change: ${error.message}`);
  if (!data) return null;
  return { status: data.status === "Awaiting payment" ? "moving" : data.status === "Done" ? "done" : "failed" };
}

const share = (tax, currency) => ({ inclusive: tax.inclusive, lines: tax.lines.map((l) => ({ name: l.name, percent: l.percent, amount: fromMinorUnits(l.amount, currency) })) });

// Works the whole change out from what is saved and held right now. Nothing the browser says about prices is used.
async function prepare({ member, orderId, assignmentIds, seatToken, seatTickets }) {
  const found = await memberOrder(member.email, orderId, "stripe_session_id, ticket_price");
  if (!found) return fail("Order not found.", 404);
  const { order, event } = found;
  const terms = seatChangeTerms(event, order);
  if (!terms.allowed) return fail(terms.reason || "Seats can't be changed on this order.", 409);
  const closed = salesClosed(event);
  if (closed) return fail(closed, 409);

  const wanted = new Set((Array.isArray(assignmentIds) ? assignmentIds : []).map(String));
  const [own, held, locked] = await Promise.all([orderSeats(order.id), heldSeats(event.id, seatToken), lockedReason(order.id)]);
  if (!held) return fail("Couldn't check your new seats. Please try again.", 503);
  if (locked) return fail(locked, 409);
  const from = own.filter((seat) => wanted.has(seat.assignmentId));
  if (!wanted.size || from.length !== wanted.size) return fail("Choose which of your seats to change.", 409);
  if (!held.length) return fail("Your hold on the new seats ran out. Please pick them again.", 409);
  if (!held.every((seat) => isOnSale(seat) && !seat.standing && seat.seatMapId === event.seating.seatMapId)) return fail("One of those seats isn't on sale. Please pick again.", 409);

  const paint = eventLevels(event.seating).length ? await sectionPaint(event.id, held.map((seat) => seat.sectionId)) : [];
  if (!paint) return fail("Couldn't check the prices of your seats. Please try again.", 503);
  const { data: rows, error } = await adminClient().from("seats").select(SEAT).in("id", held.map((seat) => seat.seatId));
  if (error) throw new Error(`Load new seats: ${error.message}`);
  const labels = new Map(rows.map((row) => [row.id, labelOf(row)]));
  const { ticketIdsOf } = seatPricing({ seating: event.seating, paint, tickets: event.tickets || [] });
  const byLabel = (a, b) => a.label.localeCompare(b.label, "en", { numeric: true });
  const to = held.map((seat) => ({ seatId: seat.seatId, label: labels.get(seat.seatId) || "Seat", ticketIds: ticketIdsOf(seat) })).sort(byLabel);
  const picked = seatTickets && typeof seatTickets === "object" ? seatTickets : {};
  const plan = planSeatChange(event, order, { from: from.sort(byLabel), to, picked, seats: own });
  if (!plan.ok) return fail(plan.error, 409);

  // Seats that change ticket follow that ticket's own sales rules.
  const fresh = new Map();
  for (const m of plan.moves) if (m.ticketId !== m.fromTicket) fresh.set(m.ticketId, { ticketId: m.ticketId, name: m.ticket, qty: (fresh.get(m.ticketId)?.qty || 0) + 1 });
  const lines = [...fresh.values()];
  if (lines.length) {
    const refused = accessProblem(event, lines.map((l) => l.ticketId), "") || ticketRulesProblem(event, lines, new Date(), { limits: false }) || releaseProblem(event, lines);
    if (refused) return fail(refused, 409);
  }
  if (event.seating.noSingles) {
    const lone = await checkLoneSeats(event, held.map((seat) => seat.seatId), seatToken);
    if (lone) return lone;
  }

  const currency = order.metadata?.currency || eventCurrency(event);
  const difference = toMinorUnits(Math.abs(plan.difference), currency);
  const tax = computeTax(event.tax, { tickets: difference, addons: 0 });
  const whole = fromMinorUnits(difference + tax.added, currency);
  const amount = plan.difference > 0 ? whole : 0;
  const giveBack = plan.difference < 0 ? whole : 0;
  const left = cents(Number(order.total) - Number(order.refunded_total || 0));
  // Sending everything back would close the order and give its seats away, and an order paid at the door has no card to send it to.
  if (giveBack > 0 && (giveBack >= left || !order.stripe_session_id)) return fail("Please contact the organiser to move to these seats.", 409);
  const listed = order.metadata?.listed;
  const metadata = {
    ...plan.after.metadata,
    ...(amount > 0 && listed ? { listed: { ...listed, tickets: cents(Number(listed.tickets) + plan.difference) } } : {}),
    ...(amount > 0 && tax.lines.length ? { tax: taxAfter(order.metadata?.tax, share(tax, currency)) } : {}),
  };
  return { order, event, currency, amount, giveBack, taxAdded: fromMinorUnits(tax.added, currency), moves: plan.moves, after: { ...plan.after, metadata } };
}

const shown = ({ moves, amount, giveBack, taxAdded, currency }) => ({
  moves: moves.map(({ from, to, ticket, diff }) => ({ from, to, ticket, diff })),
  amount,
  giveBack,
  tax: amount > 0 || giveBack > 0 ? taxAdded : 0,
  currency,
});

// The price of a change, before the buyer agrees to it.
export async function quoteSeatChange(input) {
  const change = await prepare(input);
  return change.error ? change : shown(change);
}

async function tell(to, { subject, heading, lines, key }) {
  const res = await sendSuiteEmail({
    template: "events.seat_change",
    to,
    subject,
    html: emailShell({ eyebrow: "Geiger Events · Your seats", heading, body: lines.filter(Boolean).map((l) => paragraph(esc(l))).join(""), footer: "Sent by Geiger Events on behalf of the event organiser." }),
    idempotencyKey: key,
  });
  if (!res?.ok) console.error("[seat_changes.email]", key, res?.error || "not sent");
}

async function apply(row, payment = {}) {
  const { data, error } = await adminClient().rpc("apply_seat_change", { p_change: row.id, p_intent: payment.intent || null, p_channel: payment.channel?.kind || null, p_account: payment.channel?.stripeAccount || null });
  if (error) throw new Error(`Change seats: ${error.message}`);
  return data;
}

async function tellDone(row, email, eventName, extra = "") {
  const seats = await orderSeats(row.order_id).catch(() => []);
  await tell(email, {
    subject: `Your new seats for ${eventName}`,
    heading: "Your seats have changed",
    lines: [`You're now in ${seats.map((s) => s.label).join("; ") || "your new seats"}.`, Number(row.amount) > 0 ? `You paid ${money(row.amount, row.currency)} for the change.` : "", extra, "Your ticket code stays the same, so there's nothing to download again."],
    key: `seat-change:${row.id}:done`,
  });
}

// { orderId, assignmentIds, seatToken, seatTickets, shownAmount }: moves the seats now, or returns the page to pay on.
export async function startSeatChange({ member, returnUrl, shownAmount, ...input }) {
  if (!(await underLimit(adminClient(), `seat-change:${member.id}`, 20, 3600))) return fail("You've tried this many times in the last hour. Please try again later.", 429);
  const change = await prepare({ member, ...input });
  if (change.error) return change;
  const { order, event, currency, amount, giveBack } = change;
  if (Math.round((amount - Number(shownAmount || 0)) * 100) > 0) return fail("The price of these seats has changed. Please check the new price.", 409);
  const route = amount > 0 ? await saleChannel(order.project_id, "seat changes can't be paid online yet") : null;
  if (route?.error) return route;

  const { data: hold, error: holdError } = await adminClient().rpc("hold_seats", { p_event_id: event.id, p_seat_ids: change.moves.map((m) => m.toSeat), p_token: input.seatToken, p_minutes: HOLD_MINUTES });
  if (holdError) throw new Error(`Hold seats: ${holdError.message}`);
  if (!(Array.isArray(hold) ? hold[0] : hold)?.ok) return fail(REFUSED.taken, 409);

  // One change at a time per order. A payment still open for an older one is sent back when it arrives.
  const replaced = await table().update({ status: "Replaced", decided_at: new Date().toISOString() }).eq("order_id", order.id).eq("status", "Awaiting payment");
  if (replaced.error) throw new Error(`Replace seat change: ${replaced.error.message}`);
  const { data: row, error } = await table()
    .insert({
      order_id: order.id,
      event_id: event.id,
      project_id: order.project_id,
      moves: change.moves.map(({ assignmentId, fromSeat, toSeat, ticketId, paid }) => ({ assignmentId, fromSeat, toSeat, ticketId, paid })),
      seen: { total: Number(order.total), lines: order.metadata?.lines ?? null, tierId: order.metadata?.tierId ?? null },
      after: change.after,
      amount,
      give_back: giveBack,
      currency,
      session_token: input.seatToken,
      summary: `Seats changed: ${movesText(change.moves)}`.slice(0, 500),
      requested_by: member.email,
    })
    .select("*")
    .single();
  if (error?.code === "23505") return fail("Another seat change on this order has just started. Please try again.", 409);
  if (error) throw new Error(`Save seat change: ${error.message}`);

  if (amount > 0) {
    const back = new URL(returnUrl);
    back.searchParams.set("seatChange", row.id);
    const url = await openCheckout({
      channel: route.channel,
      projectId: order.project_id,
      reference: event.id,
      items: [{ name: `New seats: ${change.moves.map((m) => m.to).join(", ")} · ${event.name}`.slice(0, 250), amount: toMinorUnits(amount, currency), quantity: 1 }],
      currency,
      successUrl: back.toString(),
      cancelUrl: returnUrl,
      email: member.email,
      expiresAt: Date.now() + PAY_MS,
      metadata: { kind: "seat_change", changeId: row.id, eventId: event.id },
    });
    return { url };
  }

  const status = await apply(row);
  if (status !== "done") {
    await table().update({ status: "Failed", decided_at: new Date().toISOString() }).eq("id", row.id).eq("status", "Awaiting payment");
    return fail(REFUSED[status] || REFUSED.changed, 409);
  }
  const back = giveBack > 0 ? await sendBack(row) : null;
  await tellDone(row, member.email, event.name, back?.sent ? `${money(giveBack, currency)} is on its way back to the card that paid.` : back ? `We couldn't send back ${money(giveBack, currency)} yet. The organiser can see it on your order.` : "");
  return { done: true, refund: back ? (back.sent ? "sent" : "failed") : "" };
}

// The seats have moved already, so a refund Stripe refuses is left on the order for the organiser.
async function sendBack(row) {
  try {
    await refundOrder({ orderId: row.order_id, body: { amount: Number(row.give_back), reason: "Moved to cheaper seats", reasonCode: "other", method: "auto" }, actor: row.requested_by });
    return { sent: true };
  } catch (e) {
    console.error("[seat_changes.refund]", row.id, e);
    const { error } = await adminClient().from("order_events").insert({ order_id: row.order_id, project_id: row.project_id, type: "note", summary: `Refund ${money(row.give_back, row.currency)} for the move to cheaper seats: it couldn't be sent automatically.`, amount: Number(row.give_back), actor: "" });
    if (error) console.error("[seat_changes.note]", row.id, error.message);
    return { sent: false };
  }
}

// The buyer paid: the seats move, or the whole payment goes back. Safe to receive twice.
export async function settleSeatChange(session, { channel, confirm, base }) {
  const { data: row, error } = await table().select("*, event:events(name), order:event_orders(buyer_email, metadata)").eq("id", session.metadata.changeId).maybeSingle();
  if (error) throw new Error(`Load seat change: ${error.message}`);
  if (!row || !(await confirm(session, channel, { projectId: row.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  const status = await apply(row, { intent, channel });
  if (status === "already") return { already: true };
  const name = row.event?.name || "your event";
  if (status === "done") {
    await tellDone(row, row.order?.buyer_email || row.requested_by, name);
    return { done: true };
  }
  // Throws when Stripe refuses, so the webhook is sent again and the money isn't forgotten.
  await returnPayment(intent, channel, { kind: "seat_change", changeId: row.id });
  if (row.status !== "Done") {
    const saved = await table().update({ status: row.status === "Awaiting payment" ? "Failed" : row.status, returned_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", row.id).neq("status", "Done");
    if (saved.error) console.error("[seat_changes.returned]", row.id, saved.error.message);
  }
  await tell(row.requested_by || payerOf(row.order || {}), {
    subject: `Your seats for ${name} haven't changed`,
    heading: "We couldn't change your seats",
    lines: [REFUSED[status] || REFUSED.changed, `The ${money(row.amount, row.currency)} you paid is on its way back to your card. Your ticket still works with the seats you had.`, `You can try again from your account: ${base || SUITE_ORIGIN}/members`],
    key: `seat-change:${row.id}:returned:${intent}`,
  });
  return { returned: true };
}
