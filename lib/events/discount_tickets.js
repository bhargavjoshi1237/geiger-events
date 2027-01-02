import { ticketDiscountIds } from "./discount_rules.js";

// Which of an event's tickets take a code. Checkout asks the ticket alone, so this is the whole answer. Pure.

const listOf = (tickets) => (Array.isArray(tickets) ? tickets : []);

export const codeReach = (tickets, id) => listOf(tickets).filter((ticket) => ticketDiscountIds(ticket).includes(String(id))).length;

export function reachLabel(tickets, id) {
  const total = listOf(tickets).length;
  const on = codeReach(tickets, id);
  if (!total) return "No tickets yet";
  if (!on) return "Not on any ticket";
  if (on < total) return `On ${on} of ${total} tickets`;
  return total === 1 ? "On your ticket" : `On all ${total} tickets`;
}

// The tickets with the code put on every one of them, or taken off every one.
export const withCode = (tickets, id, on) =>
  listOf(tickets).map((ticket) => {
    const others = ticketDiscountIds(ticket).filter((other) => other !== String(id));
    return { ...ticket, discountIds: on ? [...others, String(id)] : others };
  });
