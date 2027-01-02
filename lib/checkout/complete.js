import { fromMinorUnits } from "@geiger/pay";

import { formatDate } from "@/components/internal/screens/events/sample_data";
import { sendNotificationEmail } from "@/lib/email/notifications";
import { notifyPaymentUnfulfilled, notifyRegistrationPending, notifyTicketSold } from "@/lib/notifications/server";
import { splitRegistrationAnswers } from "@/lib/events/registration_answers";
import { stripeDetails } from "@/lib/checkout/payments";
import { lateRefusal } from "@/lib/checkout/late_refusal";
import { joinLink } from "@/lib/guest_emails/copy";
import { bookingQuote } from "@/lib/events/quote";
import { getSaleEvent } from "@/lib/events/sale_event";
import { finishTurn } from "@/lib/events/waiting_room_server";
import { recordAffiliateSale } from "@/lib/orders/affiliate";
import { recordGroupOrder } from "@/lib/orders/group_requests";
import { sendAutomaticInvoice } from "@/lib/orders/invoices";
import { linesName } from "@/lib/orders/lines";
import { openPlan } from "@/lib/orders/plans";
import { seatFields } from "@/lib/seating/seat_fields";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";
import { seatsForOrders } from "@/lib/supabase/order_seats";
import { buyTicket } from "@/lib/supabase/orders";
import { registerForEvent } from "@/lib/supabase/registrations";
import { linkTicketAnswers } from "@/lib/supabase/ticket_questions";
import { unpackLines } from "@/lib/stripe/line_metadata";
import { unpackMetadata } from "@/lib/stripe/metadata_chunks";

// Turns a payment into tickets, whoever took it. See payments.js for what a payment looks like.

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

// False when it wasn't saved.
async function storePaymentDetails(orderId, key, details) {
  if (!orderId) return false;
  try {
    const { error } = await adminClient()
      .from("event_orders")
      .update({ stripe_payment_details: details })
      .eq("id", orderId)
      .eq("stripe_session_id", key);
    if (error) throw new Error(error.message);
    return true;
  } catch (error) {
    // The tickets still have to go out.
    console.error("[checkout.fulfill] couldn't store the payment's details", error);
    return false;
  }
}

// Keeps a Stripe session on an order that was booked some other way, e.g. by a season ticket.
export const storePaymentSnapshot = (orderId, session, { source, stripeEventId, channel }) =>
  storePaymentDetails(orderId, session.id, stripeDetails(session, { source, stripeEventId, channel }));

// Stored on the order as metadata.ticketEmail, which the success screen reads to confirm the tickets went out.
async function recordTicketEmail(orderId, { to, eventUrl, result }) {
  const sb = adminClient();
  if (!sb || !orderId) return;
  try {
    const { data } = await sb.from("event_orders").select("metadata").eq("id", orderId).maybeSingle();
    const metadata = data?.metadata && typeof data.metadata === "object" ? data.metadata : {};
    const ticketEmail = {
      status: result.ok ? "sent" : result.skipped ? "off" : "failed",
      to,
      eventUrl,
      at: new Date().toISOString(),
      attempts: (Number(metadata.ticketEmail?.attempts) || 0) + 1,
      ...(result.ok ? {} : { error: String(result.error || "") }),
    };
    const { error } = await sb
      .from("event_orders")
      .update({ metadata: { ...metadata, ticketEmail } })
      .eq("id", orderId);
    if (error) console.error("[checkout.fulfill] couldn't record the ticket email", error.message);
  } catch (error) {
    console.error("[checkout.fulfill] couldn't record the ticket email", error);
  }
}

// A new order's ticket emails. A group booking is one order per attendee, so each of them gets their own ticket and the buyer hears too.
export async function sendNewOrderTickets(message) {
  let orders = [];
  let buyer = "";
  try {
    const sb = adminClient();
    const { data: first } = await sb.from("event_orders").select("metadata").eq("id", message.orderId).maybeSingle();
    const group = first?.metadata?.group;
    if (group?.id) {
      buyer = String(group.organizer || message.to || "").trim().toLowerCase();
      const { data, error } = await sb
        .from("event_orders")
        .select("id,buyer_name,buyer_email,ticket_name,quantity,total")
        .eq("event_id", message.eventId)
        .eq("metadata->group->>id", group.id);
      if (error) throw new Error(error.message);
      orders = (data || []).filter((o) => o.buyer_email);
    }
  } catch (error) {
    console.error("[checkout.fulfill] couldn't load the group's tickets", error);
  }
  const send = (o) =>
    sendTicketConfirmation({
      ...message, orderId: o.id, to: o.buyer_email, name: o.buyer_name, ticketName: o.ticket_name, quantity: o.quantity, total: o.total, once: true,
    });
  for (let i = 0; i < orders.length; i += 5) await Promise.all(orders.slice(i, i + 5).map(send));
  if (buyer && orders.some((o) => o.buyer_email.trim().toLowerCase() === buyer)) return;
  await sendTicketConfirmation({ ...message, once: true });
}

// The buyer's ticket email; also what the success screen's Resend calls. `once` marks the first send, which a retry must not repeat.
export async function sendTicketConfirmation({ orderId, eventId, to, name, ticketName, quantity, total, eventUrl = "", once = false }) {
  let result;
  try {
    const [event, bought] = await Promise.all([getEvent(eventId, { client: adminClient() }), seatsForOrders([orderId])]);
    const { seatLabel } = seatFields(bought?.get(orderId)?.seats);
    const siteOrigin = eventUrl ? new URL(eventUrl).origin : "";
    const joinUrl = joinLink(event);
    const address = [event?.address, event?.city].filter(Boolean).join(", ");
    // Free RSVPs follow the event's own confirmation switch; a paid ticket always goes out.
    const off = once && !(Number(total) > 0) && event?.rsvp?.sendConfirmation === false;
    result = off ? { ok: false, skipped: true } : to
      ? await sendNotificationEmail({
          projectId: event?.projectId,
          notification: "ticket_purchase_confirmation",
          template: "events.ticket_purchase_confirmation",
          to,
          ...(once ? { idempotencyKey: `ticket:${orderId}:${to}` } : {}),
          data: {
            buyerName: name || "there",
            eventName: event?.name || "your event",
            eventDate: event ? formatDate(event.date) : "",
            ticketType: ticketName || "General Admission",
            quantity: String(quantity),
            orderTotal: (Number(total) || 0).toFixed(2),
            orderId: String(orderId || "").slice(0, 8),
            eventUrl,
            eventTime: event?.time || "",
            // The Dash template prints the venue but not seatNote yet, so the seat also goes on the venue line.
            venueName: [joinUrl && event.type === "Online" ? "Online" : event?.venue, seatLabel].filter(Boolean).join(" · "),
            seatNote: seatLabel,
            // It has no line for the join link either, so that goes with the address.
            venueAddress: !joinUrl ? address : event.type === "Online" ? joinUrl : [address, `Join online: ${joinUrl}`].filter(Boolean).join(" · "),
            joinUrl,
            ticketsUrl: siteOrigin ? `${siteOrigin}${BASE}/login` : "",
            qrUrl: siteOrigin && orderId ? `${siteOrigin}${BASE}/api/checkout/ticket/${orderId}/qr` : "",
          },
        })
      : { ok: false, error: "no_email" };
  } catch (error) {
    console.error("[checkout.fulfill] ticket email failed", error);
    result = { ok: false, error: "request_failed" };
  }
  await recordTicketEmail(orderId, { to, eventUrl, result });
  return result;
}

// Files the buyer's registration behind a booked order and links the ticket answers saved under `clientRef`.
export async function fileOrderRegistration({ event, formId = null, name, email, quantity, answers, clientRef = null }) {
  const split = splitRegistrationAnswers(event?.questions, answers || {});
  const filed = await registerForEvent(
    {
      eventId: event.id,
      formId,
      name,
      email,
      partySize: quantity,
      dietary: split.dietary,
      accessibility: split.accessibility,
      answers: split.answers,
      requireApproval: !!event.rsvp?.requireApproval,
      allowWaitlist: event.rsvp?.waitlist !== false,
      source: "Online",
      enforceCapacity: false,
    },
    { client: adminClient() },
  );
  const registrationId = filed?.registration?.id;
  if (clientRef && registrationId) await linkTicketAnswers(clientRef, registrationId);
  if (filed?.status === "Pending" && registrationId) {
    await notifyRegistrationPending({ event, registrationId, name });
  }
  return filed;
}

async function orderForSession(key) {
  const { data, error } = await adminClient()
    .from("event_orders")
    .select("id")
    .eq("stripe_session_id", key)
    .maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  return data?.id || null;
}

// The webhook and the return page both book; whichever comes second must find the order, as a seated order's holds are gone by then.
async function bookOnce(key, order) {
  const found = (orderId) => ({ ok: true, orderId, created: false });
  const before = await orderForSession(key);
  if (before) return found(before);
  const res = await buyTicket(order, { client: adminClient() });
  if (res.ok) return res;
  const after = await orderForSession(key);
  return after ? found(after) : res;
}

// True for the one run that sends an order's emails and files its registration. Kept on the order, as the run that took the money
// may never hear back from Stripe, or may stop before it gets here. `fallback` decides when the claim itself can't be made.
async function claimFollowUp(orderId, fallback) {
  try {
    const { data, error } = await adminClient()
      .from("event_orders")
      .update({ followed_up_at: new Date().toISOString() })
      .eq("id", orderId)
      .is("followed_up_at", null)
      .select("id");
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data.length > 0 : fallback;
  } catch (error) {
    console.error("[checkout.fulfill] couldn't claim the order's follow-up", error);
    return fallback;
  }
}

// Takes back a booking whose card was never charged. Throws on failure, so the webhook's retry finishes the job.
async function cancelUnpaidOrder(key) {
  const { error } = await adminClient().rpc("cancel_unpaid_order", { p_stripe_session_id: key });
  if (error) throw new Error(`Cancel unpaid order: ${error.message}`);
}

const PENDING_NOTE = "If your bank shows a pending amount, it disappears within a few days.";
const RELEASED = {
  sold_out: "Sorry, these tickets just sold out. You haven't been charged.",
  charge_failed: "Your card couldn't be charged, so your tickets weren't booked. Please try again or use another card.",
};

// What the buyer is told when a held card didn't end in tickets; null when it did.
function heldProblem({ state, reason, failed = [] }) {
  if (state === "charged") return null;
  if (state === "refused" && failed.some((rule) => rule === "brand" || rule === "funding")) {
    return {
      ok: false,
      paid: false,
      refused: true,
      error: `This event doesn't take that kind of card, so you haven't been charged. Please use another card. ${PENDING_NOTE}`,
    };
  }
  if (state === "refused") {
    return {
      ok: false,
      paid: false,
      refused: true,
      error: `Your bank couldn't confirm the billing address and security code, so you haven't been charged. Check them and try again, or use another card. ${PENDING_NOTE}`,
    };
  }
  if (state === "released") {
    const error = RELEASED[reason] || "This payment was cancelled, so you haven't been charged.";
    return { ok: false, paid: false, soldOut: reason === "sold_out", error: `${error} ${PENDING_NOTE}` };
  }
  return {
    ok: false,
    paid: state === "processing",
    retry: true,
    error: "We're still booking your tickets. Please don't pay again; check again in a minute.",
  };
}

// Books a payment's tickets, charges it if it was only on hold, then sends the emails. Safe to run from the webhook and the
// return page at once. `place` books and cancels some other way: { book, unbook } for a place from the waiting list.
export async function completeOrder(payment, { source = "return", defer = null, place = null } = {}) {
  const { key, meta, intent } = payment;
  const extra = unpackMetadata(meta, "extra") || {};
  const buyerName = meta.name || payment.buyer.name || "";
  const buyerEmail = meta.email || payment.buyer.email || "";

  const qty = Number(meta.quantity) || 1;
  const attendees = unpackMetadata(meta, "attendees");
  // An order that mixes ticket types, at the prices the buyer was charged.
  const lines = unpackLines(meta);
  const ticketName = lines ? linesName(lines) : meta.ticketName;
  // Payments opened before quotes existed have none; buy_ticket prices those itself.
  const stored = unpackMetadata(meta, "quote");

  // Express Lane: nobody has looked at this address yet. An order that is already booked stays booked.
  if (!meta.email && buyerEmail && !(await orderForSession(key))) {
    const refused = await lateRefusal(payment, { name: buyerName, email: buyerEmail });
    if (refused) return refused;
  }

  const book = place?.book || (() => bookOnce(key, {
    eventId: meta.eventId,
    name: buyerName,
    email: buyerEmail,
    ticket: ticketName,
    ticketId: meta.ticketId || null,
    lines,
    price: Number(meta.price) || 0,
    quantity: qty,
    addons: Number(meta.addons) || 0,
    selections: extra.selections || null,
    purchasables: extra.purchasables || null,
    slot: extra.slot || null,
    slotId: meta.slotId || null,
    discountCode: meta.discountCode || null,
    donation: Number(meta.donation) || 0,
    attendees,
    bundleId: meta.bundleId || null,
    accessCode: meta.accessCode || null,
    // Only the places that were priced and paid for, whatever else the token holds by now.
    seatIds: unpackMetadata(meta, "seatIds"),
    seatToken: meta.seatToken || null,
    boothIds: unpackMetadata(meta, "boothIds"),
    boothToken: meta.boothToken || null,
    stripeSessionId: key,
    stripePaymentIntentId: intent,
    quote: bookingQuote(stored, attendees),
    clientRef: meta.clientRef || null,
  }));

  const settled = payment.settle ? await payment.settle({ book, unbook: place?.unbook || (() => cancelUnpaidOrder(key)) }) : null;
  const problem = settled ? heldProblem(settled) : null;
  if (problem) {
    if (source === "webhook" && settled.state === "unbooked") throw new Error(settled.booking?.error || "Booking failed.");
    return { ...problem, state: settled.state };
  }
  const res = settled ? settled.booking : await book();

  if (!res.ok) {
    console.error(`[checkout.fulfill] paid session ${key} has no tickets`, res.error || "sold out");
    // Not a stock problem, so a retry can succeed: failing the webhook gets it delivered again.
    if (source === "webhook" && !res.soldOut) throw new Error(res.error || "Booking failed.");
    if (source === "webhook") {
      await notifyPaymentUnfulfilled({ eventId: meta.eventId, sessionId: key, buyerName: buyerName || buyerEmail, paymentId: intent, provider: payment.takenBy });
    }
    return {
      ok: false,
      paid: true,
      retry: !res.soldOut,
      soldOut: res.soldOut,
      error: res.soldOut
        ? `Your payment went through, but the tickets ran out before we could book them. Please contact the organiser for a refund and quote ${intent || key}.`
        : "Your payment went through, but we're still booking your tickets. Please don't pay again; check again in a minute.",
    };
  }

  await finishTurn(meta.eventId, meta.turn);

  // The rest of a payment plan is saved before the tickets are confirmed, so no deposit is ever taken without its schedule.
  if (stored?.plan && payment.stripe && res.orderId) {
    await openPlan({ orderId: res.orderId, eventId: meta.eventId, plan: stored.plan, currency: stored.currency, ...payment.stripe });
  }

  // On every delivery, not only the first: a commission that failed to save gets another try.
  await recordAffiliateSale({ orderId: res.orderId, ref: meta.affiliateRef, code: meta.discountCode });

  const orderTotal = stored ? fromMinorUnits(stored.total, stored.currency) : null;
  const finishFulfillment = async () => {
    const isNew = await claimFollowUp(res.orderId, settled ? settled.first : res.created);
    const receipt = await payment.receipt({ source });
    if (receipt.details && res.orderId) await storePaymentDetails(res.orderId, key, receipt.details);

    if (isNew && meta.skipReg !== "1") {
      try {
        await fileOrderRegistration({
          event: await getSaleEvent(meta.eventId),
          formId: extra.formId || null,
          name: buyerName,
          email: buyerEmail,
          quantity: qty,
          answers: extra.answers,
          clientRef: meta.clientRef,
        });
      } catch (error) {
        console.error("[checkout.fulfill] post-payment work failed", error);
      }
    }

    // Every new paid order gets its tickets by email, approved buyers included (they skip registration above).
    if (isNew) {
      const returnUrl = String(receipt.returnUrl || "");
      await sendNewOrderTickets({
        orderId: res.orderId,
        eventId: meta.eventId,
        to: buyerEmail,
        name: buyerName,
        ticketName,
        quantity: qty,
        total: orderTotal ?? receipt.total ?? (Number(meta.price) || 0) * qty + (Number(meta.addons) || 0) * qty,
        eventUrl: returnUrl.split("?")[0].replace(/\/waitlist$/, ""),
      });
      if (returnUrl && res.orderId) await sendAutomaticInvoice(res.orderId, meta.eventId, `${new URL(returnUrl).origin}${BASE}`);
    }

    if (isNew && res.orderId && meta.groupRequest) {
      await recordGroupOrder(payment.event, {
        id: meta.groupRequest === "new" ? null : meta.groupRequest,
        name: buyerName,
        email: buyerEmail,
        qty,
        total: orderTotal ?? 0,
        orderId: res.orderId,
      });
    }

    // Deduped per order, so the webhook and verify routes both fulfilling still notify once.
    if (isNew && res.orderId) {
      await notifyTicketSold({
        eventId: meta.eventId,
        orderId: res.orderId,
        buyerName,
        quantity: qty,
        ticketName,
      });
    }
  };

  if (typeof defer === "function") defer(finishFulfillment);
  else await finishFulfillment();

  return {
    ok: true,
    orderId: res.orderId,
    sold: res.sold,
    ticket: ticketName,
    quantity: qty,
    name: buyerName,
    email: buyerEmail,
  };
}
