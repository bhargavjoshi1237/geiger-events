import { providerInfo } from "@geiger/pay";

import { completeOrder } from "@/lib/checkout/complete";
import { loadPayment } from "@/lib/checkout/payments";
import { anyBlocked } from "@/lib/events/page_access/blocked";
import { bookingQuote, major } from "@/lib/events/quote";
import { salesClosed } from "@/lib/events/sale_checks";
import { getSaleEvent } from "@/lib/events/sale_event";
import { eventStartDate } from "@/lib/events/schedule";
import { unpackMetadata } from "@/lib/stripe/metadata_chunks";
import { tellGuest } from "@/lib/waitlist/emails";
import { entryPricing } from "@/lib/waitlist/pricing";
import { bookingPrice, hasRoom, holdEnds, mayHold, onSaleNow, ticketOf, waitlistRules } from "@/lib/waitlist/rules";
import { bookEntry, dueEvents, endOffer, findByRegistration, findEntry, heldThrough, leaveLine, offerPlace, openEntries, someoneIsFirst, unbookEntry, updateEntry } from "@/lib/waitlist/store";

// Moves people off the waiting list. Every step can run twice or stop halfway: an entry is claimed ("taking") before its card is
// touched, and the timer finishes whatever a stopped run left behind.

const STUCK_MS = 5 * 60_000;
const HOUR_MS = 3_600_000;
const CARD_NOTE = "If your bank shows a pending amount, it disappears within a few days.";

const past = (time) => Boolean(time) && new Date(time).getTime() <= Date.now();
const priceOf = (event, entry) => entryPricing(event, entry)?.amount ?? (Number(ticketOf(event, entry.ticket_id)?.price) || 0);

// How a payment for this entry is booked. A card that waits keeps waiting when the place has just gone (`keepHold`).
function placeFor(entry, event, payment, { keepHold = false } = {}) {
  // Holds from before quotes existed have none; those book at the price the guest agreed to.
  const quote = bookingQuote(unpackMetadata(payment.meta, "quote"));
  const agreed = { price: entry.price ?? payment.meta.price, unit_price: entry.unit_price ?? payment.meta.unitPrice };
  return {
    async book() {
      const price = quote ? Number(payment.meta.price) || 0 : bookingPrice(agreed, entryPricing(event, entry));
      const booked = await bookEntry(entry.id, { price, key: payment.key, intent: payment.intent, quote });
      if (booked.ok) return booked;
      if (booked.full && keepHold) return { ok: false, error: "The place has just gone." };
      return { ok: false, soldOut: true };
    },
    unbook: () => unbookEntry(entry.id, payment.key, "charge_failed"),
  };
}

// Charges a claimed entry's held card and books its place. Resolves to "booked", "full" (still held), "failed" (waiting again).
async function charge(entry, event) {
  const { problem, payment } = await loadPayment(entry.pay_channel, entry.pay_ref);
  if (problem?.paid) throw new Error("The payment is still being processed.");
  if (problem || payment.ended) {
    // The provider or the organiser let the hold go already.
    await unbookEntry(entry.id, entry.pay_ref, "hold_ended");
    await tellGuest("hold_ended", entry, event);
    return "failed";
  }
  const result = await completeOrder(payment, { source: "waitlist", place: placeFor(entry, event, payment, { keepHold: true }) });
  if (result.ok) {
    await updateEntry(entry.id, { state: "booked", hold_until: null, note: null }, "taking");
    return "booked";
  }
  if (result.state === "unbooked") {
    await updateEntry(entry.id, { state: "held" }, "taking");
    return "full";
  }
  await tellGuest("charge_failed", entry, event);
  return "failed";
}

async function claimAndCharge(entry, event) {
  const claimed = await updateEntry(entry.id, { state: "taking" }, "held");
  return claimed ? charge({ ...entry, ...claimed }, event) : "gone";
}

async function offer(entry, event) {
  const start = eventStartDate(event)?.getTime() ?? Infinity;
  const until = new Date(Math.min(Date.now() + Math.max(1, waitlistRules(event).claimWindowHours) * HOUR_MS, start));
  if (until.getTime() <= Date.now()) return "full";
  if (!(await offerPlace(entry.id, until))) return "full";
  if (waitlistRules(event).notify) await tellGuest("offered", { ...entry, state: "offered", offer_until: until.toISOString() }, event);
  return "offered";
}

// A free ticket needs nothing more from the guest.
async function bookFree(entry, event) {
  const booked = await bookEntry(entry.id, { price: 0, key: null, intent: null, quote: bookingQuote(entryPricing(event, entry)?.stored) });
  if (!booked.ok) return booked.gone ? "gone" : "full";
  await completeOrder(
    {
      key: null, intent: null, settle: null, buyer: { name: entry.name, email: entry.email },
      meta: { eventId: event.id, name: entry.name, email: entry.email, ticketId: entry.ticket_id, ticketName: entry.ticket_name, quantity: String(entry.quantity), skipReg: "1" },
      receipt: async () => ({ total: 0, returnUrl: "", details: null }),
    },
    { source: "waitlist", place: { book: async () => booked } },
  );
  return "booked";
}

const promote = (entry, event) => (priceOf(event, entry) > 0 ? offer(entry, event) : bookFree(entry, event));

// Gives free places to the line: held cards first, in order, then everyone else if the organiser turned auto-promote on.
export async function serveWaitlist(eventId) {
  let event = await getSaleEvent(eventId);
  if (!event || salesClosed(event)) return 0;
  const line = (await openEntries(eventId)).filter((entry) => entry.here);
  const turns = [
    ...line.filter((entry) => entry.state === "held" && !past(entry.hold_until)).map((entry) => [entry, claimAndCharge]),
    ...(waitlistRules(event).autoPromote ? line.filter((entry) => entry.state === "waiting").map((entry) => [entry, promote]) : []),
  ];
  let served = 0;
  for (const [entry, serve] of turns) {
    if (!hasRoom(event, entry.ticket_id, entry.quantity) || !onSaleNow(event, entry)) continue;
    try {
      // Someone blocked after they joined keeps nobody else waiting.
      if (await anyBlocked(event.projectId, [entry.email])) continue;
      const outcome = await serve(entry, event);
      if (outcome === "booked" || outcome === "offered") served++;
    } catch (error) {
      // One guest's trouble mustn't hold up the people behind them; the timer comes back to this entry.
      console.error("[waitlist.serve]", entry.id, error);
    }
    event = (await getSaleEvent(eventId)) || event;
  }
  return served;
}

// Before a sale: whoever is first in line gets a free place ahead of the buyer. Resolves to the event with the places that are left.
export async function eventAfterWaitlist(event) {
  try {
    if (!(await someoneIsFirst(event))) return event;
    await serveWaitlist(event.id);
    return (await getSaleEvent(event.id)) || event;
  } catch (error) {
    // The list's own trouble must not stop ticket sales; the timer serves it later.
    console.error("[waitlist.first]", error);
    return event;
  }
}

async function finishRelease(entry, event, { note, tell }) {
  const { problem, payment } = await loadPayment(entry.pay_channel, entry.pay_ref);
  if (problem?.paid) throw new Error("The payment is still being processed.");
  // Charged in that same moment: the guest has paid, so they keep the place.
  if (payment && !(await payment.release(note))) return charge(entry, event);
  await unbookEntry(entry.id, entry.pay_ref, note);
  if (tell) await tellGuest(tell, entry, event);
  return "released";
}

// Lets a held card go. The hold's end is moved to now first, so if this stops halfway the timer releases it and never charges it.
export async function releaseHold(entry, { note = "hold_ended", tell = null, event = null } = {}) {
  const claimed = await updateEntry(entry.id, { state: "taking", hold_until: new Date().toISOString() }, "held");
  if (!claimed) return "gone";
  return finishRelease({ ...entry, ...claimed }, event || (await getSaleEvent(entry.event_id)), { note, tell });
}

// Ends an offer, unless it was paid in the meantime.
async function closeOffer(entry, event, state) {
  if (entry.pay_ref) {
    const { problem, payment } = await loadPayment(entry.pay_channel, entry.pay_ref, { closeUnpaid: true });
    if (problem?.paid) return "busy";
    if (payment) {
      const result = await completeOrder(payment, { source: "waitlist", place: placeFor(entry, event, payment) });
      if (result.ok) return "booked";
    }
  }
  return (await endOffer(entry.id, state)) ? "ended" : "gone";
}

// Before an account is disconnected: its held cards could never be charged or let go by us afterwards.
export async function releaseHoldsThrough(organizationId, channel) {
  const entries = await heldThrough(organizationId, channel);
  for (let at = 0; at < entries.length; at += 5) {
    const done = await Promise.allSettled(entries.slice(at, at + 5).map((entry) => releaseHold(entry, { tell: "hold_ended" })));
    for (const { reason } of done) if (reason) console.error("[waitlist.disconnect]", reason);
  }
}

export async function leaveWaitlist(entry) {
  const event = await getSaleEvent(entry.event_id);
  let outcome = "left";
  if (entry.state === "held") outcome = await releaseHold(entry, { note: "left", event });
  else if (entry.state === "offered") outcome = await closeOffer(entry, event, "left");
  if (["booked", "busy", "gone"].includes(outcome)) return outcome;
  await leaveLine(entry.id);
  return "left";
}

// The organiser's own Promote button: works out of turn and while sales are closed, but never beyond the places there are.
// Resolves to "booked", "offered", "full", "failed" or "gone"; "none" for someone who never picked a ticket, who is simply confirmed.
export async function promoteGuest(registrationId) {
  const entry = await findByRegistration(registrationId);
  if (!entry || (entry.state === "left" && entry.here)) return "none";
  if (entry.state === "offered") return "offered";
  if (!entry.here || !["waiting", "lapsed", "held"].includes(entry.state)) return "gone";
  const event = await getSaleEvent(entry.event_id);
  if (!event || !hasRoom(event, entry.ticket_id, entry.quantity)) return "full";
  return entry.state === "held" ? claimAndCharge(entry, event) : promote(entry, event);
}

// Clears up what time or the organiser has ended, then hands out free places and tells people who may now hold a card.
export async function tidyWaitlist(eventId) {
  const event = await getSaleEvent(eventId);
  if (!event) return;
  const rules = waitlistRules(event);
  const over = event.status === "Ended";
  for (const entry of await openEntries(eventId)) {
    try {
      const gone = !entry.here || over;
      if (entry.state === "held" && (gone || !rules.cardHolds || past(entry.hold_until))) {
        const outcome = await releaseHold(entry, { tell: entry.here ? "hold_ended" : null, event });
        if (!entry.here && outcome === "released") await leaveLine(entry.id);
      } else if (entry.state === "offered" && (gone || (past(entry.offer_until) && (!entry.pay_until || past(entry.pay_until))))) {
        const outcome = await closeOffer(entry, event, gone ? "left" : "lapsed");
        if (outcome === "ended" && !gone) await tellGuest("offer_ended", entry, event);
      } else if (entry.state === "taking" && new Date(entry.updated_at).getTime() < Date.now() - STUCK_MS) {
        await (past(entry.hold_until) ? finishRelease(entry, event, { note: "hold_ended", tell: "hold_ended" }) : charge(entry, event));
      }
    } catch (error) {
      console.error("[waitlist.tidy]", entry.id, error);
    }
  }
  await serveWaitlist(eventId);

  if (!rules.cardHolds) return;
  for (const entry of await openEntries(eventId)) {
    if (entry.state !== "waiting" || entry.invited_at || entry.place > rules.holdFirst) continue;
    const told = await updateEntry(entry.id, { invited_at: new Date().toISOString() }, "waiting");
    if (told && mayHold(event, entry) && holdEnds(event)) await tellGuest("may_hold", entry, event);
  }
}

async function tidyDue(until) {
  const due = await dueEvents();
  let done = 0;
  for (const eventId of due) {
    if (Date.now() > until) break;
    await tidyWaitlist(eventId).catch((error) => console.error("[waitlist.run]", eventId, error));
    done++;
  }
  return { due: due.length, done };
}

// Guests who joined without picking a ticket have no entry here, so the older job serves them. Loaded only now, as checkout uses this file too.
async function serveGuests(options) {
  const { runWaitlist } = await import("@/lib/registrations/waitlist_job");
  const result = await runWaitlist(options);
  if (result.ok === false) throw new Error(result.error);
  return result;
}

// The timer's work, within one request's time. The two halves fail on their own, and the second always keeps a quarter of the time.
export async function runDue({ now = new Date(), budgetMs = 45_000, request = null } = {}) {
  const until = Date.now() + budgetMs;
  const errors = [];
  const failed = (step) => (error) => {
    console.error(`[waitlist.${step}]`, error);
    errors.push(`${step}: ${error?.message || error}`);
  };
  const line = await tidyDue(until - budgetMs / 4).catch(failed("line"));
  const guests = await serveGuests({ now, budgetMs: Math.max(0, until - Date.now()), request }).catch(failed("guests"));
  return { ok: !errors.length, ...line, guests, ...(errors.length ? { error: errors.join("; ") } : {}) };
}

const view = (entry) => ({ ok: true, waitlist: entry.state, orderId: entry.order_id || null });

// A payment made from a guest's own waiting list page: a card to hold, or the price of a place they were offered.
// `name` is the payment's `pay` value. Runs from the page and the webhook, like any other payment.
export async function settleWaitlistPayment(payment, { name, source = "return", defer = null }) {
  const { waitlistEntry, waitlistKind, eventId } = payment.meta;
  const entry = await findEntry(waitlistEntry);
  if (!entry || entry.event_id !== eventId) {
    if (payment.settle) await payment.release("waitlist_unknown");
    return { ok: false, paid: !payment.settle, error: "We couldn't match this payment to the waiting list." };
  }
  const event = await getSaleEvent(entry.event_id);

  if (waitlistKind === "offer") {
    // Opening the payment again closed the earlier one; a PayPal button from back then is still on an old tab.
    const isCurrent = !entry.pay_ref || entry.order_id || [payment.key, payment.meta.beside?.split(":")[1]].includes(entry.pay_ref);
    if (!isCurrent && payment.settle) {
      await payment.release("waitlist_reopened");
      return { ok: false, paid: false, error: `This place was opened again somewhere else, so this payment hasn't been charged. ${CARD_NOTE}` };
    }
    const result = await completeOrder(payment, { source, defer, place: placeFor(entry, event, payment) });
    return result.ok ? { ...result, waitlist: "booked" } : result;
  }

  if (entry.pay_ref === payment.key || entry.order_id) {
    if (entry.pay_ref !== payment.key && payment.settle) await payment.release("waitlist_booked");
    return view(entry);
  }
  const hold = await payment.hold();
  if (hold.status !== "held") return { ok: false, paid: false, error: "Your card is no longer on hold. You haven't been charged." };
  if (hold.failed.length) {
    await payment.release("card_checks");
    return { ok: false, paid: false, refused: true, error: `This card didn't pass the event's card checks, so it isn't on hold and you haven't been charged. Please use another card. ${CARD_NOTE}` };
  }

  const { meta } = payment;
  const stored = unpackMetadata(meta, "quote");
  const until = waitlistRules(event).cardHolds ? holdEnds(event, { providerDays: providerInfo(name)?.holdDays, heldUntil: hold.heldUntil }) : null;
  const saved =
    until &&
    (await updateEntry(
      entry.id,
      {
        state: "held", pay_channel: name, pay_ref: payment.key, note: null, hold_until: until.toISOString(), currency: meta.currency,
        price: Number(meta.price) || 0, unit_price: Number(meta.unitPrice) || 0,
        amount: stored ? major(stored, stored.total) : Math.round((Number(meta.unitPrice) || 0) * entry.quantity * 100) / 100,
      },
      "waiting",
    ));
  if (!saved) {
    await payment.release("waitlist_changed");
    const now = await findEntry(entry.id);
    if (now?.state === "held" || now?.order_id) return view(now);
    return { ok: false, paid: false, error: `Cards can't be held for this event any more, so yours has been let go. ${CARD_NOTE}` };
  }
  await tellGuest("held", { ...entry, ...saved }, event);
  // A place may be free already; if using it fails here, the timer tries again.
  await serveWaitlist(entry.event_id).catch((error) => console.error("[waitlist.settle]", error));
  return view((await findEntry(entry.id)) || saved);
}
