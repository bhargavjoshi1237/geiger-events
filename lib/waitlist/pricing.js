import { priceCheckout } from "@/lib/events/checkout_pricing";
import { eventCurrency } from "@/lib/events/currencies";
import { buildQuote, major, orderRecord, storedQuote } from "@/lib/events/quote";

// What an entry's ticket costs right now, added up like any other order: { price, unitPrice, amount, currency, quote, stored },
// or null when it isn't sold any more. `member` is memberAtCheckout() for the guest, when they're signed in.
export function entryPricing(event, entry, member = null) {
  const qty = entry.quantity;
  const priced = priceCheckout(event, { ticketId: entry.ticket_id || null, quantity: qty }, { isMember: Boolean(member) });
  if (!priced.ok) return null;
  const currency = eventCurrency(event);
  const quote = buildQuote(event, { currency, ticketSubtotal: priced.ticketSubtotal, qty, member });
  const record = orderRecord(quote, { event, qty, unit: priced.unitPrice, earlybird: priced.earlybird, member });
  return { ...priced, currency, quote, amount: major(quote, quote.total), stored: storedQuote(quote, { unit: priced.unitPrice, record }) };
}
