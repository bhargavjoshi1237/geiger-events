import { isGatedTicket } from "@/lib/events/access_codes";
import { requiresApproval } from "@/lib/events/approval";
import { priceCheckout } from "@/lib/events/checkout_pricing";
import { eventCurrency } from "@/lib/events/currencies";
import { maxOrderQty } from "@/lib/events/group";
import { bookingQuote, buildQuote, major, orderRecord, storedQuote, stripeLines } from "@/lib/events/quote";
import { ticketAvailable } from "@/lib/events/reserved";
import { hasStock, releaseProblem } from "@/lib/events/sale_checks";
import { eventSlots, slotBookingRequired, slotRemaining } from "@/lib/events/slots";

// Door and kiosk sales: which ways to pay are open, what an order costs and what it records. The server decides all of it; the device only shows it. Pure.

export const MAX_DOOR_QTY = 10;

// `online` is Stripe on the organiser's own account; `card` is money taken on another terminal, so it is only written down.
export const DOOR_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "online", label: "Card (Stripe)" },
  { value: "card", label: "Other card terminal" },
  { value: "comp", label: "Free of charge" },
];

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const same = (a, b) => a != null && b != null && String(a) === String(b);
const fail = (error, status = 409) => ({ ok: false, error, status });

export const cleanBuyer = ({ name, email }) => ({ name: text(name, 120), email: text(email, 254).toLowerCase() });

// The ways to pay this code may use. A kiosk is unattended, so it only ever offers payment by card through Stripe.
export function doorMethods(rules, { kiosk = false, online = false } = {}) {
  return DOOR_METHODS.map((m) => m.value).filter((m) => rules?.door?.[m] === true && (m === "online" ? online : !kiosk));
}

// Why this code may not sell at this event at all, or "".
export function closedAtDoor(event, rules, { kiosk = false } = {}) {
  if (!rules?.door?.on) return "Door sales are turned off for this event. Turn them on in Check-in, Door Sales.";
  if (kiosk && !(rules.kiosk?.on && rules.kiosk.buy)) return "This kiosk doesn't sell tickets. Please ask a member of staff.";
  if (event.status === "Draft") return "This event isn't published yet, so its tickets aren't on sale.";
  if (event.status === "Cancelled") return "This event was cancelled.";
  if (kiosk && requiresApproval(event)) return "The organiser approves each guest for this event. Please ask a member of staff.";
  return "";
}

// Tickets on offer. Staff see every ticket; a kiosk leaves out the hidden ones and those that need an access code.
export function doorTickets(event, { kiosk = false } = {}) {
  const tickets = (Array.isArray(event.tickets) ? event.tickets : []).filter((t) => t?.id != null);
  if (!tickets.length) return [{ id: null }];
  return kiosk ? tickets.filter((t) => (t.rules?.visibility || "public") !== "hidden" && !isGatedTicket(event, t.id)) : tickets;
}

// The entry times to choose from when the event sells by time: [{ id, label, start, left, delta, ticketIds }].
export function doorSlots(event) {
  if (!slotBookingRequired(event)) return [];
  return eventSlots(event)
    .filter((slot) => slot.enabled !== false)
    .map((slot) => {
      const left = slotRemaining(slot, event.slotsSold);
      return {
        id: String(slot.id),
        label: slot.label || slot.start || "Entry time",
        start: slot.start || "",
        left: Number.isFinite(left) ? left : null,
        delta: Number(slot.priceDelta) || 0,
        ticketIds: Array.isArray(slot.allowedTickets) && slot.allowedTickets.length ? slot.allowedTickets.map(String) : null,
      };
    });
}

// One door order at the event's own prices, tax and quantity rules. `comp` gives the tickets away.
export function priceDoorOrder(event, { ticketId = null, quantity = 1, slotId = null, comp = false, kiosk = false }) {
  const qty = Math.floor(Number(quantity) || 0);
  if (!doorTickets(event, { kiosk }).some((t) => (t.id == null ? ticketId == null : same(t.id, ticketId)))) return fail("That ticket isn't on sale any more.");
  const most = Math.min(MAX_DOOR_QTY, maxOrderQty(event, ticketId));
  if (qty < 1 || qty > most) return fail(`You can sell up to ${most} of this ticket in one order.`, 400);
  if (slotBookingRequired(event) && !slotId) return fail("Choose an entry time.", 400);

  const pricing = priceCheckout(event, { ticketId, quantity: qty, slotId });
  if (!pricing.ok) return fail(pricing.error, pricing.status);
  const unit = comp ? 0 : pricing.unitPrice;
  const quote = buildQuote(event, {
    currency: eventCurrency(event),
    ticketSubtotal: comp ? 0 : pricing.ticketSubtotal,
    addonUnit: comp ? 0 : pricing.addonUnit,
    qty,
  });
  return { ok: true, qty, unit, pricing, quote, total: major(quote, quote.total), comp };
}

export function stockProblem(event, { ticketId, qty }) {
  if (!hasStock(event, { ticketId, qty })) return "There aren't enough of that ticket left.";
  return releaseProblem(event, [{ ticketId, qty }]);
}

// Exact totals for 1 to 10 of a ticket, so the device never has to work out a price: [{ total, tax, taxIncluded }].
function doorTotals(event, { ticketId, slotId = null, kiosk = false }) {
  const totals = [];
  for (let quantity = 1; quantity <= MAX_DOOR_QTY; quantity++) {
    const order = priceDoorOrder(event, { ticketId, quantity, slotId, kiosk });
    if (!order.ok) break;
    const { quote } = order;
    totals.push({ total: order.total, tax: major(quote, quote.tax.lines.reduce((sum, line) => sum + line.amount, 0)), taxIncluded: Boolean(quote.tax.inclusive) });
  }
  return totals;
}

// What the device shows: each ticket with its totals by the entry time's price change ("0" without one). `problems` says why a ticket can't be sold here.
export function doorMenu(event, { kiosk = false, problems = {} } = {}) {
  const slots = doorSlots(event);
  // Priced as if every time had room: how many are left is shown beside it and checked when selling.
  const roomy = slots.length ? { ...event, slots: event.slots.map((s) => ({ ...s, capacity: 0, maxPerOrder: null })) } : event;
  const tickets = doorTickets(event, { kiosk }).map((ticket) => {
    const own = slots.filter((s) => !s.ticketIds || s.ticketIds.some((id) => same(id, ticket.id)));
    const prices = Object.fromEntries((slots.length ? own : [{ id: null, delta: 0 }]).map((s) => [String(s.delta), s.id]));
    const left = ticket.id == null ? Infinity : ticketAvailable(event, ticket, event.ticketSold || {});
    const priced = priceCheckout(roomy, { ticketId: ticket.id, quantity: 1, slotId: own[0]?.id ?? null });
    return {
      id: ticket.id,
      name: priced.ok ? priced.ticketName : ticket.name || "Ticket",
      left: Number.isFinite(left) ? left : null,
      problem: problems[String(ticket.id)] || (slots.length && !own.length ? "No entry time is set up for this ticket." : "") || (priced.ok ? "" : priced.error),
      totals: Object.fromEntries(Object.entries(prices).map(([delta, slotId]) => [delta, doorTotals(roomy, { ticketId: ticket.id, slotId, kiosk })])),
    };
  });
  return { tickets, slots };
}

// Why the sale can't be made this way, or "". An order that costs nothing needs no payment, whatever was chosen.
export function doorSaleProblem(rules, { methods, method, total, buyer, kiosk = false }) {
  if (total > 0 || method === "comp") {
    if (!DOOR_METHODS.some((m) => m.value === method)) return "Choose how the guest pays.";
    if (!methods.includes(method)) return method === "online" ? "Card payments through Stripe aren't available for this event." : "That way to pay is turned off for this event.";
  }
  if (buyer.email && !EMAIL.test(buyer.email)) return "That email address doesn't look right.";
  if ((rules?.door?.requireEmail || kiosk) && !buyer.email) return "Enter an email address for the ticket.";
  if (kiosk && !buyer.name) return "Enter your name.";
  return "";
}

// What the order keeps about the sale. `sale` makes a repeated request find the first order; a Stripe sale has its session for that.
export function doorRecord({ method, total, comp, staff, saleId, kiosk }) {
  const paidBy = comp ? "comp" : total > 0 ? method : "free";
  return { method: paidBy, staff: text(staff, 120), ...(paidBy === "online" ? {} : { sale: saleId }), ...(kiosk ? { kiosk: true } : {}) };
}

function stored(event, order, door) {
  const { quote, unit, qty, pricing } = order;
  const record = orderRecord(quote, { event, qty, unit, earlybird: order.comp ? 0 : pricing.earlybird });
  return storedQuote(quote, { unit, record: { ...record, door } });
}

const booking = (event, order, buyer) => ({
  eventId: event.id,
  name: buyer.name,
  email: buyer.email,
  ticketId: order.pricing.ticketId,
  price: order.comp ? 0 : order.pricing.price,
  quantity: order.qty,
  addons: order.comp ? 0 : order.pricing.addonUnit,
  slotId: order.pricing.slot?.id ?? null,
});

// buyTicket's input for a sale that is settled on the spot.
export const recordedOrder = (event, order, buyer, door) => ({
  ...booking(event, order, buyer),
  name: buyer.name || "Walk-in",
  ticket: order.pricing.ticketName,
  slot: order.pricing.slot,
  quote: bookingQuote(stored(event, order, door)),
});

// The Stripe side of a sale: its lines and the details fulfillCheckoutSession books from once the payment is confirmed. `pack` is packMetadata.
export function paidOrder(event, order, buyer, door, pack) {
  const { quote, pricing, qty, unit } = order;
  const name = `${pricing.ticketName}${qty > 1 ? ` × ${qty}` : ""} — ${event.name}`.slice(0, 220);
  const extras = quote.addons > 0 ? [{ name: pricing.slot?.label ? `Time slot: ${pricing.slot.label}`.slice(0, 250) : "Add-ons", amount: Math.round(quote.addons / qty), quantity: qty }] : [];
  // Stripe has no negative lines, so an order with something taken off is one line at the full total.
  const items = quote.off > 0
    ? [{ name, amount: quote.total, quantity: 1 }]
    : stripeLines(quote, { eventName: event.name, tickets: [{ name: pricing.ticketName, unit, qty }], addons: extras, donationName: "Donation" });
  const { eventId, name: buyerName, email, ticketId, price, quantity, addons, slotId } = booking(event, order, buyer);
  const extra = pack("extra", { slot: pricing.slot });
  const packed = pack("quote", stored(event, order, door));
  if (!extra || !packed) return null;
  return {
    items,
    currency: quote.currency,
    metadata: {
      eventId,
      ticketName: [...pricing.ticketName].slice(0, 250).join(""),
      ticketId: ticketId == null ? "" : String(ticketId),
      slotId: slotId == null ? "" : String(slotId),
      price: String(price),
      quantity: String(quantity),
      addons: String(addons),
      donation: "0",
      name: buyerName,
      email,
      skipReg: "1",
      ...extra,
      ...packed,
    },
  };
}
