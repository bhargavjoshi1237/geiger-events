import { priceCheckout } from "@/lib/events/checkout_pricing";

// An entry's ticket at the price the page sells it for right now, or null when it isn't sold any more.
export function entryPricing(event, entry) {
  const priced = priceCheckout(event, { ticketId: entry.ticket_id || null, quantity: entry.quantity });
  return priced.ok ? priced : null;
}

export const eventCurrency = (event) => String(event?.payments?.currency || "usd").toLowerCase();
