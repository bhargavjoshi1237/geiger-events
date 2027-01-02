import { HELD_SESSION_MS, checkoutChannel, statementDescriptor } from "@/lib/checkout/channel";
import { loadPayment } from "@/lib/checkout/payments";
import { startCheckout } from "@/lib/checkout/start";
import { eventCurrency } from "@/lib/events/currencies";
import { bookingRefusal } from "@/lib/events/page_access/server";
import { stripeLines } from "@/lib/events/quote";
import { formCodeProblem } from "@/lib/events/sale_form";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { buyerLimitProblem } from "@/lib/orders/buyer_limit";
import { packMetadata } from "@/lib/stripe/metadata_chunks";
import { adminClient } from "@/lib/supabase/admin";
import { tellGuest } from "@/lib/waitlist/emails";
import { entryPricing } from "@/lib/waitlist/pricing";
import { holdEnds, joinProblem, mayHold, ticketOf, waitlistRules } from "@/lib/waitlist/rules";
import { leaveWaitlist, releaseHold, settleWaitlistPayment } from "@/lib/waitlist/serve";
import { findEntry, joinLine, updateEntry } from "@/lib/waitlist/store";

// What a guest can do with their own place: join, hold a card or let it go, take an offered place, leave.

const answer = (body, status = 200) => ({ status, body });
const fail = (error, status = 409) => answer({ ok: false, error }, status);
// The offer outlives its payment by this much, so a payment made in its last second still finds the place.
const SETTLE_MS = 5 * 60_000;

// The page's lock and blocked contacts, or null.
async function lockRefusal(request, event, { email, ownLink = false }) {
  const refused = await bookingRefusal(request, event.id, { email, kind: "checkout", ownLink });
  // Being on the list already is what brings people here, so it's no reason to stop them.
  return refused && refused.code !== "waitlisted" ? fail(refused.error, refused.status) : null;
}

// Why this guest can't have a place, or null: the lock, blocked contacts and the limit per person.
async function guestRefusal(request, event, { email, quantity, ownLink = false }) {
  const refused = await lockRefusal(request, event, { email, ownLink });
  if (refused) return refused;
  const over = await buyerLimitProblem(event, { email, qty: quantity });
  return over ? fail(over) : null;
}

export async function joinWaitlist(event, input, request) {
  const guest = { name: String(input.name || "").trim().slice(0, 200), email: String(input.email || "").trim().slice(0, 320) };
  const quantity = Number(input.quantity);
  const locked = await lockRefusal(request, event, guest);
  if (locked) return locked;
  const problem = joinProblem(event, { ...guest, ticketId: input.ticketId, quantity });
  if (problem) return fail(problem);
  const over = await buyerLimitProblem(event, { email: guest.email, qty: quantity });
  if (over) return fail(over);
  if (!(await underLimit(adminClient(), `waitlist-join:${callerKey(request)}`, 20, 600))) return fail("That's a lot of sign-ups. Please try again in 10 minutes.", 429);
  if (!(await underLimit(adminClient(), `waitlist-join-event:${event.id}`, 3000, 3600))) return fail("This waitlist is very busy right now. Please try again in a few minutes.", 429);
  const wrongCode = await formCodeProblem(request, event, input.formCode);
  if (wrongCode) return fail(wrongCode.error, wrongCode.status);

  const ticket = ticketOf(event, input.ticketId);
  const { entry, created } = await joinLine({ eventId: event.id, ticketId: String(ticket.id), ticketName: ticket.name || "Ticket", quantity, ...guest });
  await tellGuest(created ? "joined" : "link", entry, event);
  // Only the inbox proves an address is theirs, so someone else typing it never gets the link.
  return answer(created ? { ok: true, token: entry.access_token } : { ok: true, already: true });
}

// The guest's place as their page shows it. `member` is their membership here, when they're signed in with one.
export function waitlistView(entry, event, member = null) {
  const state = entry.here || entry.order_id ? entry.state : "left";
  const rules = waitlistRules(event);
  const ends = holdEnds(event);
  const priced = entryPricing(event, entry, member);
  const agreed = ["held", "taking", "booked"].includes(state) && entry.amount != null;
  return {
    ok: true,
    state,
    place: state === "waiting" || state === "held" ? entry.place : null,
    name: entry.name,
    email: entry.email,
    ticket: entry.ticket_name,
    quantity: entry.quantity,
    amount: agreed ? Number(entry.amount) : priced?.amount ?? 0,
    currency: (agreed && entry.currency) || eventCurrency(event),
    canHold: Boolean(ends && priced?.amount > 0 && mayHold(event, entry)),
    holdFirst: rules.cardHolds ? rules.holdFirst : null,
    holdEnds: ends?.toISOString() || null,
    holdUntil: state === "held" ? entry.hold_until : null,
    offerUntil: state === "offered" ? entry.offer_until : null,
    note: state === "waiting" ? entry.note || null : null,
    orderId: entry.order_id || null,
  };
}

const viewNow = async (entry, event, member) => answer(waitlistView((await findEntry(entry.id)) || entry, event, member));

async function openPayment(entry, event, { kind, returnUrl, inPage, expiresAt, request, member }) {
  const priced = entryPricing(event, entry, member);
  if (!priced || !(priced.amount > 0)) return fail("This ticket isn't on sale any more.");
  if (event.payments?.enabled === false) return fail("Online payments are switched off for this event.");
  // The link came by email, so it stands in for the page's lock.
  const refused = await guestRefusal(request, event, { email: entry.email, quantity: entry.quantity, ownLink: true });
  if (refused) return refused;
  const route = await checkoutChannel(event);
  if (route.error) return fail(route.error, route.status);

  const { currency, quote } = priced;
  const quoteMeta = packMetadata("quote", priced.stored);
  if (!quoteMeta) return fail("This order's details are too long to process. Please contact the organiser.", 400);
  const started = await startCheckout({
    channel: route.channel,
    also: route.also,
    event,
    items: stripeLines(quote, { eventName: event.name, tickets: [{ name: entry.ticket_name, unit: priced.unitPrice, qty: entry.quantity }], addons: [], donationName: "" }),
    discount: quote.off > 0 ? { amountOff: quote.off, name: "Discount" } : null,
    currency,
    email: entry.email,
    descriptor: statementDescriptor(event),
    metadata: {
      eventId: event.id,
      waitlistEntry: entry.id,
      waitlistKind: kind,
      ticketId: entry.ticket_id,
      ticketName: [...entry.ticket_name].slice(0, 250).join(""),
      price: String(priced.price),
      unitPrice: String(priced.unitPrice),
      quantity: String(entry.quantity),
      currency,
      name: entry.name.slice(0, 500),
      email: entry.email.slice(0, 500),
      skipReg: "1",
      ...quoteMeta,
      ...(route.channel.kind === "demo" ? { paymentMode: "demo" } : {}),
    },
    expiresAt,
    returnUrl,
    inPage,
    holdOnly: kind === "hold",
  });
  return answer({ ok: true, ...started });
}

async function claimOffer(entry, event, options) {
  const over = "This offer has ended, so the place has gone to the next person in line.";
  if (entry.state !== "offered" || new Date(entry.offer_until).getTime() <= Date.now()) return fail(over);
  if (entry.pay_ref) {
    // Close the payment they opened before, so one place is never paid for twice.
    const { problem, payment } = await loadPayment(entry.pay_channel, entry.pay_ref, { closeUnpaid: true });
    if (problem?.paid) return fail(problem.error);
    if (payment) {
      const settled = await settleWaitlistPayment(payment, { name: entry.pay_channel });
      if (settled.ok || settled.paid) return settled.ok ? viewNow(entry, event, options.member) : fail(settled.error);
    }
  }
  const expiresAt = Date.now() + HELD_SESSION_MS;
  const payUntil = new Date(expiresAt + SETTLE_MS).toISOString();
  if (!(await updateEntry(entry.id, { pay_until: payUntil, pay_ref: null, pay_channel: null }, "offered"))) return fail(over);
  const forget = () => updateEntry(entry.id, { pay_until: null }, "offered");
  let opened;
  try {
    opened = await openPayment(entry, event, { ...options, kind: "offer", expiresAt });
  } catch (error) {
    await forget();
    throw error;
  }
  const { sessionId, pay } = opened.body.payment || opened.body;
  await (opened.body.ok ? updateEntry(entry.id, { pay_ref: sessionId, pay_channel: pay }, "offered") : forget());
  return opened;
}

const ACTIONS = {
  hold: (entry, event, options) =>
    mayHold(event, entry) && holdEnds(event)
      ? openPayment(entry, event, { ...options, kind: "hold" })
      : fail("You can't hold a card for this event right now. Please refresh the page."),
  claim: claimOffer,
  async release(entry, event, { member }) {
    await releaseHold(entry, { note: "released", event });
    return viewNow(entry, event, member);
  },
  async leave(entry, event, { member }) {
    const outcome = await leaveWaitlist(entry);
    if (outcome === "busy") return fail("Your bank is still processing a payment for this place. Please try again in a few minutes.");
    return viewNow(entry, event, member);
  },
};

export async function waitlistAction(entry, event, { action, returnUrl, inPage = false, request = null, member = null }) {
  if (!Object.hasOwn(ACTIONS, action)) return fail("Invalid request.", 400);
  if (!entry.here && !entry.order_id) return fail("You're no longer on this waitlist.");
  return ACTIONS[action](entry, event, { returnUrl, inPage, request, member });
}
