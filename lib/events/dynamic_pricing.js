import { eventMoment, eventStartsAt } from "./event_moment.js";

// Prices that move by rule: with the share sold, as the event gets closer, or with the size of the order. Pure, shared by the page and the server.

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;
const limit = (value) => (value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
const DAY = 86_400_000;

export const pricingRules = (event) => (Array.isArray(event?.pricingRules) ? event.pricingRules : []);

// The change a rule makes to an amount, kept inside its own lowest and highest price.
function adjust(price, { direction, adjustment, value, floor, ceiling }) {
  const step = adjustment === "flat" ? Number(value) || 0 : (price * (Number(value) || 0)) / 100;
  let next = direction === "decrease" ? price - step : price + step;
  const low = limit(floor);
  const high = limit(ceiling);
  // A guardrail stops the rule from going further; it never moves the price the other way.
  if (direction === "decrease" && low != null) next = Math.max(next, Math.min(price, low));
  if (direction !== "decrease" && high != null) next = Math.min(next, Math.max(price, high));
  return cents(Math.max(0, next));
}

function shareSold(event, ticket) {
  const qty = Number(ticket.qty) || 0;
  if (qty > 0) return ((Number(event.ticketSold?.[ticket.id]) || 0) / qty) * 100;
  const capacity = Number(event.capacity) || 0;
  return capacity > 0 ? ((Number(event.sold) || 0) / capacity) * 100 : 0;
}

function timeRuleOn(event, config, now) {
  if (config.trigger === "on_date") {
    const from = eventMoment(config.at, event.timezone);
    return Boolean(from && now >= from);
  }
  const start = eventStartsAt(event);
  return Boolean(start && now.getTime() >= start.getTime() - (Number(config.daysBefore) || 0) * DAY);
}

// What a ticket costs right now, before early bird and discounts. Free tickets stay free.
export function currentPrice(event, ticket, now = new Date()) {
  let price = Number(ticket?.price) || 0;
  if (price <= 0) return price;
  for (const rule of pricingRules(event)) {
    const c = rule.config || {};
    if (rule.kind === "demand" && shareSold(event, ticket) >= (Number(c.threshold) || 0)) {
      price = adjust(price, { direction: "increase", adjustment: "percent", value: c.bump, floor: c.floor, ceiling: c.ceiling });
    }
    if (rule.kind === "time" && timeRuleOn(event, c, now)) price = adjust(price, c);
  }
  return price;
}

// The quantity rule an order of `qty` tickets earns: the one with the highest minimum it reaches.
export function quantityRule(event, qty) {
  return (
    pricingRules(event)
      .filter((rule) => rule.kind === "quantity" && qty >= Math.max(1, Number(rule.config?.minQty) || 1))
      .sort((a, b) => (Number(b.config.minQty) || 0) - (Number(a.config.minQty) || 0))[0] || null
  );
}

// What that rule adds to (positive) or takes off (negative) the tickets, for the whole order.
export function quantityChange(event, { qty, ticketSubtotal }) {
  const rule = quantityRule(event, qty);
  const subtotal = cents(ticketSubtotal);
  if (!rule || subtotal <= 0) return 0;
  const c = rule.config || {};
  if (c.applyPer === "order") return cents(adjust(subtotal, { ...c, floor: null, ceiling: null }) - subtotal);
  const each = subtotal / qty;
  return cents(cents(adjust(each, c) - each) * qty);
}
