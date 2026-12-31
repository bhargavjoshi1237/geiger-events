import { fromMinorUnits } from "@geiger/pay";

import { formatDate } from "@/components/internal/screens/events/sample_data";
import { sendNotificationEmail } from "@/lib/email/notifications";
import { notifyPaymentUnfulfilled, notifyRegistrationPending, notifyTicketSold } from "@/lib/notifications/server";
import { splitRegistrationAnswers } from "@/lib/events/registration_answers";
import { joinLink } from "@/lib/guest_emails/copy";
import { linesName } from "@/lib/orders/lines";
import { seatFields } from "@/lib/seating/seat_fields";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";
import { seatsForOrders } from "@/lib/supabase/order_seats";
import { buyTicket } from "@/lib/supabase/orders";
import { registerForEvent } from "@/lib/supabase/registrations";
import { linkTicketAnswers } from "@/lib/supabase/ticket_questions";
import { confirmChannel, pay, stripeForChannel } from "@/lib/pay/server";
import { unpackLines } from "@/lib/stripe/line_metadata";
import { unpackMetadata } from "@/lib/stripe/metadata_chunks";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

const STRIPE_EXPANSIONS = [
  "payment_intent.payment_method",
  "payment_intent.latest_charge.balance_transaction",
];

function safeStripeValue(value) {
  if (Array.isArray(value)) return value.map(safeStripeValue);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "client_secret")
      .map(([key, child]) => [key, safeStripeValue(child)]),
  );
}

async function retrieveCheckoutDetails(sessionId, channel) {
  const { stripe, options } = stripeForChannel(channel);
  const session = await stripe.checkout.sessions.retrieve(
    sessionId,
    { expand: STRIPE_EXPANSIONS },
    options,
  );

  const lineItems = [];
  for await (const item of stripe.checkout.sessions.listLineItems(
    sessionId,
    { limit: 100 },
    options,
  )) {
    lineItems.push(item);
  }
  session.line_items = {
    object: "list",
    data: lineItems,
    has_more: false,
    url: `/v1/checkout/sessions/${sessionId}/line_items`,
  };

  return session;
}

function paymentIntentId(session) {
  return typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id || null;
}

async function storePaymentSnapshot(orderId, session, { source, stripeEventId, channel }) {
  if (!orderId) return false;
  const sb = adminClient();
  if (!sb) {
    console.error("[checkout.fulfill] service-role client unavailable; Stripe snapshot not stored");
    return false;
  }

  const snapshot = {
    schemaVersion: 1,
    capturedAt: new Date().toISOString(),
    source,
    stripeEventId: stripeEventId || null,
    // demo = Geiger's sandbox, connected = the organization's Stripe account, platform = before Connect.
    channel: session.metadata?.paymentMode === "demo" ? "demo" : channel.kind,
    stripeAccount: channel.stripeAccount || null,
    checkoutSession: safeStripeValue(session),
  };
  const { error } = await sb
    .from("event_orders")
    .update({ stripe_payment_details: snapshot })
    .eq("id", orderId)
    .eq("stripe_session_id", session.id);
  if (error) {
    console.error("[checkout.fulfill] couldn't store Stripe snapshot", error.message);
    return false;
  }
  return true;
}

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

async function orderForSession(sessionId) {
  const { data, error } = await adminClient()
    .from("event_orders")
    .select("id")
    .eq("stripe_session_id", sessionId)
    .maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  return data?.id || null;
}

// The webhook and the return page both book; whichever comes second must find the order, as a seated order's holds are gone by then.
async function bookOnce(sessionId, order) {
  const found = (orderId) => ({ ok: true, orderId, created: false });
  const before = await orderForSession(sessionId);
  if (before) return found(before);
  const res = await buyTicket(order, { client: adminClient() });
  if (res.ok) return res;
  const after = await orderForSession(sessionId);
  return after ? found(after) : res;
}

// getEvent answers null for a failed read too, and a payment must not be turned away over that: throwing gets it tried again.
async function eventForPayment(eventId) {
  const event = await getEvent(eventId, { client: adminClient() });
  if (event || !eventId) return event;
  const { data, error } = await adminClient().from("events").select("id").eq("id", eventId).is("deleted_at", null).maybeSingle();
  if (error || data) throw new Error(`Load event ${eventId}: ${error?.message || "read failed"}`);
  return null;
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
async function cancelUnpaidOrder(sessionId) {
  const { error } = await adminClient().rpc("cancel_unpaid_order", { p_stripe_session_id: sessionId });
  if (error) throw new Error(`Cancel unpaid order: ${error.message}`);
}

const PENDING_NOTE = "If your bank shows a pending amount, it disappears within a few days.";
const RELEASED = {
  sold_out: "Sorry, these tickets just sold out. You haven't been charged.",
  charge_failed: "Your card couldn't be charged, so your tickets weren't booked. Please try again or use another card.",
};

// What the buyer is told when a held card didn't end in tickets; null when it did.
function heldProblem({ state, reason }) {
  if (state === "charged") return null;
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

// Closes a payment nobody has made yet, so it can't go through after its buyer is told they weren't charged. Resolves to the
// session as it is afterwards: if it was paid in that same moment, closing fails and the paid session comes back.
async function closeUnpaidSession(session, { stripe, options }) {
  try {
    await stripe.checkout.sessions.expire(session.id, {}, options);
    return { ...session, status: "expired" };
  } catch (error) {
    const now = await stripe.checkout.sessions.retrieve(session.id, {}, options);
    if (now.status === "open") throw error;
    return now;
  }
}

export async function fulfillCheckoutSession(
  sessionId,
  {
    source = "return",
    stripeEventId = null,
    checkoutSession = null,
    defer = null,
    channel = { kind: "platform" },
    closeUnpaid = false,
  } = {},
) {
  const { stripe, options } = stripeForChannel(channel);
  let session = checkoutSession || (await stripe.checkout.sessions.retrieve(sessionId, {}, options));
  if (closeUnpaid && session.status === "open" && session.metadata?.eventId) {
    session = await closeUnpaidSession(session, { stripe, options });
  }
  // An event with card checks: the card is on hold, and is only charged once it passes and the tickets are booked.
  const held = session.payment_status !== "paid" && pay.holds.isHeld(session);
  if (session.payment_status !== "paid" && !held) {
    const processing = session.status === "complete";
    return {
      ok: false,
      status: session.payment_status,
      paid: processing,
      error: processing
        ? "Your bank is still processing this payment. Your tickets are booked once it clears, so please don't pay again."
        : "This payment wasn't completed, so you haven't been charged.",
    };
  }

  const meta = session.metadata || {};
  if (!(await confirmChannel(session, channel, await eventForPayment(meta.eventId)))) {
    console.warn(`[checkout.fulfill] session ${session.id} refused on the ${channel.kind} channel`);
    const demo = channel.kind === "demo" || meta.paymentMode === "demo";
    return {
      ok: false,
      error: demo
        ? "This event has stopped taking demo payments, so no tickets were issued."
        : "We couldn't match this payment to the event.",
    };
  }
  const extra = unpackMetadata(meta, "extra") || {};

  // Express Lane orders carry no buyer in metadata — Stripe collected it on the hosted page.
  const buyer = session.customer_details || {};
  const buyerName = meta.name || buyer.individual_name || buyer.name || "";
  const buyerEmail = meta.email || buyer.email || "";

  const qty = Number(meta.quantity) || 1;
  const attendees = unpackMetadata(meta, "attendees");
  // An order that mixes ticket types, at the prices the buyer was charged.
  const lines = unpackLines(meta);
  const ticketName = lines ? linesName(lines) : meta.ticketName;

  const book = () => bookOnce(session.id, {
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
    stripeSessionId: session.id,
    stripePaymentIntentId: paymentIntentId(session),
  });

  const settled = held
    ? await pay.holds.settle({ stripe, options, session, book, unbook: () => cancelUnpaidOrder(session.id) })
    : null;
  const problem = settled ? heldProblem(settled) : null;
  if (problem) {
    if (source === "webhook" && settled.state === "unbooked") throw new Error(settled.booking?.error || "Booking failed.");
    return problem;
  }
  const res = settled ? settled.booking : await book();

  if (!res.ok) {
    console.error(`[checkout.fulfill] paid session ${session.id} has no tickets`, res.error || "sold out");
    // Not a stock problem, so a retry can succeed: failing the webhook makes Stripe deliver it again.
    if (source === "webhook" && !res.soldOut) throw new Error(res.error || "Booking failed.");
    if (source === "webhook") {
      await notifyPaymentUnfulfilled({
        eventId: meta.eventId,
        sessionId: session.id,
        buyerName: buyerName || buyerEmail,
        paymentId: paymentIntentId(session),
      });
    }
    return {
      ok: false,
      paid: true,
      retry: !res.soldOut,
      soldOut: res.soldOut,
      error: res.soldOut
        ? `Your payment went through, but the tickets ran out before we could book them. Please contact the organiser for a refund and quote ${paymentIntentId(session) || session.id}.`
        : "Your payment went through, but we're still booking your tickets. Please don't pay again; check again in a minute.",
    };
  }

  const finishFulfillment = async () => {
    const isNew = await claimFollowUp(res.orderId, settled ? settled.first : res.created);
    let detailedSession = session;
    try {
      detailedSession = await retrieveCheckoutDetails(sessionId, channel);
      await storePaymentSnapshot(res.orderId, detailedSession, {
        source,
        stripeEventId,
        channel,
      });
    } catch (error) {
      console.error("[checkout.fulfill] Stripe enrichment failed", error);
    }

    if (isNew && meta.skipReg !== "1") {
      try {
        const event = await getEvent(meta.eventId, { client: adminClient() });
        await fileOrderRegistration({
          event,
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
      const returnUrl = detailedSession.return_url || detailedSession.success_url || "";
      await sendNewOrderTickets({
        orderId: res.orderId,
        eventId: meta.eventId,
        to: buyerEmail,
        name: buyerName,
        ticketName,
        quantity: qty,
        total:
          typeof detailedSession.amount_total === "number"
            ? fromMinorUnits(detailedSession.amount_total, detailedSession.currency || "usd")
            : (Number(meta.price) || 0) * qty + (Number(meta.addons) || 0) * qty,
        eventUrl: returnUrl.split("?")[0],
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
