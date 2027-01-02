// Server-side checkout pricing: every amount comes from the event's own config and the buyer's live holds, never from the browser.
// Mirrors the storefront's derivePricing (public_page/checkout/pricing.js), so the charge matches what the buyer was shown.

import { buildTickets } from "@/components/internal/screens/events/public_page/tickets";
import { bundlePrice, eventBundles } from "@/lib/events/bundles";
import { earlybirdEnabled, earlybirdReduction } from "@/lib/events/earlybird";
import { isGroupQty } from "@/lib/events/group";
import { priceLines } from "@/lib/events/line_pricing";
import { buyablePackage } from "@/lib/events/packages";
import { purchasableUnitPrice, ticketOfferings, visiblePurchasables } from "@/lib/events/purchasables";
import { eventSlots, slotBookingEnabled, slotRemaining } from "@/lib/events/slots";
import { linesFromSeats, linesName } from "@/lib/orders/lines";
import { seatPricing } from "@/lib/seating/levels";
import { isOnSale } from "@/lib/seating/seat_rules";

const fail = (error, status = 400) => ({ ok: false, error, status });
const same = (a, b) => a != null && b != null && String(a) === String(b);
const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

function eventTickets(event) {
  return Array.isArray(event.tickets) ? event.tickets : [];
}

// The ticket line: a bundle, one of the event's tickets, or the page's stand-in ticket when the event lists none.
function resolveTicket(event, { ticketId, bundleId }) {
  if (bundleId) {
    const bundle = eventBundles(event).find((b) => same(b.id, bundleId));
    if (!bundle) return null;
    const priceById = Object.fromEntries(eventTickets(event).map((t) => [String(t.id), Number(t.price) || 0]));
    return { name: bundle.name, price: bundlePrice(bundle, priceById) };
  }
  if (ticketId != null) {
    const ticket = eventTickets(event).find((t) => same(t.id, ticketId)) || buyablePackage(event, ticketId);
    return ticket ? { name: ticket.name || "Ticket", price: Number(ticket.price) || 0 } : null;
  }
  if (eventTickets(event).length) return null;
  const [standIn] = buildTickets(event);
  return standIn ? { name: standIn.name, price: Number(standIn.price) || 0 } : null;
}

// Each seat sells under the ticket the buyer chose for it, else the order's own, and its price level or section has to offer that ticket.
// Seats under one ticket are an ordinary order for that ticket; several tickets make `lines`.
function priceSeats(event, { ticketId, bundleId, seatTickets }, seats, paint) {
  if (!seats.length) return fail("Your seat hold ran out. Please pick your seats again.", 409);
  if (bundleId) return fail("Seats can't be picked for a bundle. Please choose a ticket for them instead.", 409);
  const { seatMapId } = event.seating || {};
  // hold_seats refuses these too; this also covers a seat the organiser took off sale after it was held.
  if (!seats.every((seat) => isOnSale(seat) && !seat.standing && same(seat.seatMapId, seatMapId))) {
    return fail("One of those seats isn't on sale. Please pick your seats again.", 409);
  }
  const { ticketIdsOf } = seatPricing({ seating: event.seating, paint });
  const chosen = {};
  for (const seat of seats) {
    const pick = seatTickets?.[seat.seatId] ?? ticketId;
    if (!ticketIdsOf(seat).some((id) => same(id, pick))) {
      return fail("One of those seats isn't sold under the ticket chosen for it. Please pick your seats again.", 409);
    }
    chosen[seat.seatId] = String(pick);
  }

  const qty = seats.length;
  const [first, ...others] = new Set(Object.values(chosen));
  if (!others.length) return { ok: true, qty, ticketId: first, lines: null };
  const lines = linesFromSeats(Object.keys(chosen), chosen, eventTickets(event));
  if (lines.reduce((sum, line) => sum + line.qty, 0) !== qty) {
    return fail("One of those tickets isn't on sale any more. Please refresh the page.", 409);
  }
  return { ok: true, qty, ticketId: null, lines };
}

// Booths sell at their own prices (direct) or at their package's ticket price (tier), as the booth picker enforces.
function priceBooths(event, { ticketId, bundleId }, booths) {
  if (!booths.length) return fail("Your booth hold ran out. Please pick your stand again.", 409);
  if (bundleId) return fail("Stands can't be booked as a bundle. Please pick your stand again.", 409);
  if (event.expo?.pricing === "direct") {
    const sum = booths.reduce((total, booth) => total + (Number(booth.price) || 0), 0);
    return { ok: true, qty: booths.length, price: sum / booths.length };
  }
  const boothTiers = event.expo?.boothTiers || {};
  if (!booths.every((booth) => same(boothTiers[booth.boothId], ticketId))) {
    return fail("Those booths aren't sold under this package. Please pick your stand again.", 409);
  }
  return { ok: true, qty: booths.length };
}

function resolveSlot(event, slotId, { ticketId, ticketIds }, qty) {
  if (slotId == null || slotId === "" || !slotBookingEnabled(event)) return { slot: null, delta: 0 };
  const slot = eventSlots(event, { ticketId: ticketId ?? undefined, ticketIds })
    .filter((s) => s.enabled !== false)
    .find((s) => same(s.id, slotId));
  if (!slot) return { error: "That time slot isn't available any more. Please pick another." };
  if (slot.maxPerOrder && qty > slot.maxPerOrder) return { error: `That time slot takes up to ${slot.maxPerOrder} per order.` };
  if (slotRemaining(slot, event.slotsSold) < qty) return { error: "That time slot doesn't have enough places left. Please pick another." };
  const delta = Number(slot.priceDelta) || 0;
  return { slot: { id: slot.id, label: slot.label, band: slot.band, start: slot.start || "", priceDelta: delta }, delta };
}

// Offering choices re-priced from the event's own options; anything the event doesn't offer for these tickets is dropped.
// `missing` says which required choice wasn't made.
function priceOfferings(event, ticketNames, requested) {
  let unit = 0;
  let missing = "";
  const selections = [];
  for (const offering of ticketOfferings(event, ticketNames)) {
    const asked = (Array.isArray(requested) ? requested : []).find((s) => s?.offering === offering.name);
    const labels = new Set((Array.isArray(asked?.choices) ? asked.choices : []).map((c) => c?.label));
    const picked = offering.options.filter((opt) => labels.has(opt.label));
    const choices = (offering.selectionType === "single" ? picked.slice(0, 1) : picked).map((opt) => ({
      label: opt.label,
      price: Number(opt.price) || 0,
    }));
    if (!choices.length) {
      if (offering.required && offering.selectionType === "single") missing ||= `Please choose an option for ${offering.name}.`;
      continue;
    }
    unit += choices.reduce((sum, c) => sum + c.price, 0);
    selections.push({ offering: offering.name, type: offering.selectionType, choices });
  }
  return { unit, missing, selections: selections.length ? selections : null };
}

// Purchasables re-priced from the event's catalogue, limited to the ones its rules show for this order.
function pricePurchasables(event, context, requested) {
  const wanted = new Map();
  for (const p of Array.isArray(requested) ? requested : []) {
    const count = Math.max(0, Math.floor(Number(p?.quantity) || 0));
    if (p?.id != null && count > 0) wanted.set(String(p.id), count);
  }
  const visible = visiblePurchasables(event, { ...context, selectedIds: [...wanted.keys()] });

  let unit = 0;
  let missing = "";
  const purchasables = [];
  for (const p of visible) {
    let count = wanted.get(String(p.id));
    if (!count) {
      if (p.required) missing ||= `Please add ${p.name}.`;
      continue;
    }
    if (p.pickType !== "quantity") count = 1;
    else if (p.maxPerOrder) count = Math.min(count, p.maxPerOrder);
    const left = event.addonsLeft?.[p.id];
    if (left != null && count * context.qty > left) return { error: left > 0 ? `Only ${left} of ${p.name} left.` : `${p.name} has sold out.` };
    const total = purchasableUnitPrice(p, p.pickType === "quantity" ? count : true);
    unit += total;
    purchasables.push({ id: p.id, name: p.name, pickType: p.pickType, quantity: count, price: p.price, total });
  }
  return { unit, missing, purchasables: purchasables.length ? purchasables : null };
}

// `seats` and `booths` are the buyer's live holds ({ seatId, sectionId, rowLabel, seatMapId, kind, active, standing } / { boothId, price }), or null when the order has none.
// `paint` is the price level paint over those seats; `seatTickets` is the ticket the buyer chose for each seat.
// `isMember` is true only for a signed-in member the server looked up.
// The result's `missing` says which required choice or add-on wasn't picked; only a checkout where the buyer could pick one refuses on it.
// Its `ticketId` is the ticket the order turned out to be for. An order that mixes tickets has none: it has `lines`, and its `price` and `unitPrice` are averages for display only.
export function priceCheckout(event, input, { seats = null, booths = null, paint = [], isMember = false } = {}) {
  const { bundleId = null, quantity, slotId = null, selections, purchasables, attendees, seatTickets = null } = input;

  const seated = seats ? priceSeats(event, { ticketId: input.ticketId, bundleId, seatTickets }, seats, paint) : null;
  if (seated && !seated.ok) return seated;
  const ticketId = seated ? seated.ticketId : input.ticketId ?? null;
  const mixed = seated?.lines ? priceLines(event, seated.lines) : null;

  const ticket = mixed
    ? { name: linesName(mixed.lines), price: mixed.price }
    : resolveTicket(event, { ticketId: bundleId ? null : ticketId, bundleId });
  if (!ticket) return fail("That ticket isn't on sale any more. Please refresh the page.", 409);

  let price = ticket.price;
  let qty = seated ? seated.qty : Math.max(1, Math.floor(Number(quantity) || 1));
  if (booths && !seats) {
    const boothed = priceBooths(event, { ticketId, bundleId }, booths);
    if (!boothed.ok) return boothed;
    qty = boothed.qty;
    if (boothed.price != null) price = boothed.price;
  }

  // Extras cost the same for every seat, so a mixed order gets only the ones all of its tickets would.
  const pricedTicketId = bundleId ? null : ticketId;
  const ticketIds = mixed?.lines.map((line) => line.ticketId);
  const slotResult = resolveSlot(event, slotId, { ticketId: pricedTicketId, ticketIds }, qty);
  if (slotResult.error) return fail(slotResult.error, 409);

  // An event can have both: choices that belong to the ticket, and things to add to the order.
  const offered = priceOfferings(event, mixed ? mixed.lines.map((line) => line.name) : [ticket.name], selections);
  const extras = pricePurchasables(event, { slot: slotResult.slot, ticketId: pricedTicketId, ticketIds, qty, isMember }, purchasables);
  if (extras.error) return fail(extras.error, 409);

  // A group order fans out to one ticket per attendee and earns the group discount, so it must meet the event's group rules.
  const isGroup = !bundleId && !mixed && isGroupQty(event, pricedTicketId, qty);
  const attendeeList = isGroup && Array.isArray(attendees) && attendees.length === qty ? attendees : null;

  const earlybird = !bundleId && earlybirdEnabled(event) ? earlybirdReduction(event, price) : 0;
  const unitPrice = mixed ? mixed.unitPrice : Math.max(0, price - earlybird);

  return {
    ok: true,
    // A bundle's tickets are listed on the bundle, so no single one is kept.
    ticketId: pricedTicketId,
    ticketName: ticket.name,
    price,
    unitPrice,
    ticketSubtotal: mixed ? mixed.ticketSubtotal : cents(unitPrice * qty),
    lines: mixed ? mixed.lines : null,
    earlybird: mixed ? mixed.earlybird : cents(earlybird * qty),
    qty,
    addonUnit: offered.unit + extras.unit + slotResult.delta,
    selections: offered.selections,
    purchasables: extras.purchasables,
    missing: offered.missing || extras.missing,
    slot: slotResult.slot,
    attendees: attendeeList,
    isGroup: Boolean(attendeeList),
  };
}
