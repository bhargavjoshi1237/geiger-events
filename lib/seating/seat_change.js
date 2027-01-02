import { eventStartsAt } from "../events/event_moment.js";
import { linesName, orderLines } from "../orders/lines.js";

// Buyers changing their own seats: who may, what each move costs, and what the order looks like afterwards. Pure; events.apply_seat_change does the moving.

const DAY = 86_400_000;
const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;
const no = (reason) => ({ allowed: false, reason });
const fail = (error) => ({ ok: false, error });

export const MAX_SEAT_MOVES = 10;

// `cheaper` is what happens when a buyer moves to a cheaper seat: "no" stops them, "keep" lets them without money back, "refund" sends the difference back.
export const DEFAULT_SEAT_CHANGES = { enabled: false, cutoffDays: 1, cheaper: "no" };

export function seatChangeSettings(event) {
  const saved = event?.seating?.changes || {};
  return {
    enabled: Boolean(saved.enabled) && Boolean(event?.seating?.seatMapId),
    cutoffDays: Math.max(0, Number(saved.cutoffDays ?? DEFAULT_SEAT_CHANGES.cutoffDays) || 0),
    cheaper: ["keep", "refund"].includes(saved.cheaper) ? saved.cheaper : "no",
  };
}

// Whether this buyer may change seats on this order. `order` is a raw event_orders row; an empty reason means there is nothing to say about it.
export function seatChangeTerms(event, order, { now = new Date() } = {}) {
  const { enabled, cutoffDays, cheaper } = seatChangeSettings(event);
  const meta = order.metadata || {};
  if (!enabled) return no("");
  const closed = Boolean(order.cancelled_at) || ["cancelled", "refunded"].includes(order.status) || (Number(order.total) > 0 && Number(order.refunded_total) >= Number(order.total));
  if (closed) return no("");
  if (event.orderPolicy?.selfService === false) return no("Please contact the organiser about this order.");
  // These share or split one payment, so one order's seats can't be priced by themselves.
  if (meta.plan || meta.bundle || meta.group?.id || meta.season || meta.charge) return no("Please contact the organiser to change the seats on this order.");
  const start = eventStartsAt(event);
  if (start && now.getTime() > start.getTime() - cutoffDays * DAY) return no(cutoffDays > 0 ? "It's too close to the event to change seats." : "This event has started, so seats can't be changed.");
  return { allowed: true, reason: "", cheaper };
}

// The order's tickets once some seats have moved. Each seat keeps what was paid for it, plus what the move cost.
function orderAfter(event, order, moves) {
  // Read as $0, a price that wasn't loaded would be saved on the order.
  if (order.ticket_price == null) throw new Error("Seat change: the order was loaded without its ticket price.");
  const seats = orderLines(order).flatMap((line) => Array.from({ length: line.qty }, () => ({ ...line, ticketId: line.ticketId ?? "", qty: 1 })));
  for (const move of moves) {
    const seat = seats.find((s) => !s.moved && s.ticketId === move.fromTicket);
    if (!seat) return null;
    Object.assign(seat, { moved: true, unit: move.step < 0 ? seat.unit * (move.paid / (move.paid - move.step)) : seat.unit + move.diff });
    if (move.ticketId !== move.fromTicket) Object.assign(seat, { ticketId: move.ticketId, name: move.ticket, price: move.price });
  }
  const order_ = (event.tickets || []).map((t) => String(t.id));
  const ids = [...new Set(seats.map((s) => s.ticketId))].sort((a, b) => order_.indexOf(a) - order_.indexOf(b));
  const lines = ids.map((id) => {
    const own = seats.filter((s) => s.ticketId === id);
    return { ticketId: id, name: own[0].name, qty: own.length, price: cents(Math.max(...own.map((s) => s.price))), unit: cents(own.reduce((sum, s) => sum + s.unit, 0) / own.length) };
  });
  const average = (key) => cents(lines.reduce((sum, l) => sum + l[key] * l.qty, 0) / seats.length);
  const one = lines.length === 1;
  return { ticketName: linesName(lines), ticketPrice: average("price"), metadata: { lines: one ? null : lines, tierId: one ? lines[0].ticketId : null, unitPaid: average("unit") } };
}

// How much of the listed price this order really cost, after codes and other discounts. Money back for a cheaper seat follows it.
function paidShare(order, seats) {
  const meta = order.metadata || {};
  const listed = seats.reduce((sum, seat) => sum + (Number(seat.paid) || 0), Number(meta.listed?.addons) || 0);
  const tax = meta.tax && !meta.tax.inclusive ? Number(meta.tax.amount) || 0 : 0;
  const paid = Number(order.total) - (Number(order.refunded_total) || 0) - tax - (Number(meta.donation?.amount) || 0);
  return listed > 0 ? Math.min(1, Math.max(0, paid / listed)) : 1;
}

// `from` is [{ assignmentId, seatId, label, ticketId, paid }], `to` is [{ seatId, label, ticketIds }] in the same order, `picked` the ticket chosen for each new seat.
// Staying on the same ticket is free whatever the price is today; another ticket costs the difference between its price and what the old seat cost.
// A seat's `paid` is its price before the order's discounts, and `seats` lists every seat on the order, so the discounts can be shared out.
export function planSeatChange(event, order, { from, to, picked = {}, seats = from }) {
  if (!from.length || from.length !== to.length) return fail(`Choose ${from.length || "your"} new ${from.length === 1 ? "seat" : "seats"}.`);
  if (from.length > MAX_SEAT_MOVES) return fail(`You can change up to ${MAX_SEAT_MOVES} seats at a time.`);
  const { cheaper } = seatChangeSettings(event);
  const only = orderLines(order);
  const tickets = new Map((event.tickets || []).map((t) => [String(t.id), t]));
  const share = paidShare(order, seats);
  const moves = [];
  for (const [i, seat] of to.entries()) {
    const old = from[i];
    const fromTicket = String(old.ticketId || only[0].ticketId || "");
    const asked = String(picked[seat.seatId] ?? "");
    const ticketId = seat.ticketIds.includes(asked) ? asked : seat.ticketIds.includes(fromTicket) ? fromTicket : seat.ticketIds[0];
    const ticket = tickets.get(ticketId);
    if (!ticket) return fail(`${seat.label} isn't on sale. Please pick another seat.`);
    const price = cents(ticket.price);
    const paid = cents(old.paid);
    let step = ticketId === fromTicket ? 0 : cents(price - paid);
    if (step < 0 && cheaper === "no") return fail(`${seat.label} costs less than your seat. Please pick one at the same price or higher.`);
    if (step < 0 && cheaper === "keep") step = 0;
    const diff = step < 0 ? cents(step * share) : step;
    moves.push({ assignmentId: old.assignmentId, fromSeat: old.seatId, toSeat: seat.seatId, from: old.label, to: seat.label, fromTicket, ticketId, ticket: ticket.name || "Ticket", price, step, diff, paid: cents(paid + step) });
  }
  const after = orderAfter(event, order, moves);
  if (!after) return fail("The seats on this order have changed. Please reload the page.");
  return { ok: true, moves, difference: cents(moves.reduce((sum, m) => sum + m.diff, 0)), after };
}

// The order's tax with this change's share added. `share` is computeTax()'s answer in the main unit: { inclusive, lines: [{ name, percent, amount }] }.
export function taxAfter(tax, share) {
  if (!share?.lines?.length) return tax || null;
  const lines = (tax?.lines || []).map((line) => ({ ...line }));
  for (const extra of share.lines) {
    const line = lines.find((l) => l.name === extra.name && Number(l.percent) === Number(extra.percent));
    if (line) line.amount = cents(Number(line.amount) + extra.amount);
    else lines.push({ ...extra });
  }
  return { taxNumber: "", ...tax, inclusive: tax ? Boolean(tax.inclusive) : share.inclusive, amount: cents(lines.reduce((sum, l) => sum + Number(l.amount), 0)), lines };
}

// "A 1 to F 12, A 2 to F 13", for the order's history and the email.
export const movesText = (moves) => moves.map((m) => `${m.from} to ${m.to}`).join(", ");
