import { after } from "next/server";

import { sendNewOrderTickets } from "@/lib/checkout/complete";
import { fulfillPayment } from "@/lib/checkout/fulfill";
import { cleanBuyer, closedAtDoor, DOOR_METHODS, doorMenu, doorMethods, doorRecord, doorSaleProblem, paidOrder, priceDoorOrder, recordedOrder, stockProblem } from "@/lib/checkin/door_order";
import { placeProblems } from "@/lib/checkin/door_places";
import { checkStaffCode } from "@/lib/checkin/staff_code_check";
import { eventCurrency } from "@/lib/events/currencies";
import { getSaleEvent } from "@/lib/events/sale_event";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { notifyTicketSold } from "@/lib/notifications/server";
import { sendAutomaticInvoice } from "@/lib/orders/invoices";
import { channelForSession, channelParam, pay, saleChannel, stripeForChannel } from "@/lib/pay/server";
import { UUID_RE, json } from "@/lib/sourcing/server";
import { packMetadata } from "@/lib/stripe/metadata_chunks";
import { getDemoStripe, isDemoConfigured, isStripeConfigured } from "@/lib/stripe/server";
import { adminClient } from "@/lib/supabase/admin";
import { buyTicket } from "@/lib/supabase/orders";
import { limitKey } from "@/lib/visits/limit_key";

// Door and kiosk sales. The staff access code is the credential; prices, tax and what may be sold come from the event, never from the device.

const fail = (error, status = 409, more = {}) => json({ ok: false, error, ...more }, status);
const SESSION = /^cs_[A-Za-z0-9_]{8,200}$/;
// Stripe keeps a session payable for at least 30 minutes.
const SESSION_MS = 31 * 60_000;

// The Stripe account a card payment at this event goes to, or the reason there is none.
async function cardChannel(event) {
  if (event.payments?.enabled === false) return { error: "Online payments are turned off for this event." };
  if (!isStripeConfigured() && !isDemoConfigured()) return { error: "Card payments aren't set up on this site." };
  return saleChannel(event.projectId, "cards can't be charged here yet");
}

async function orderOf(sb, eventId, column, value) {
  const { data, error } = await sb.from("event_orders").select("id,buyer_name,ticket_name,quantity,total").eq("event_id", eventId).eq(column, value).limit(1).maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  return data;
}

const soldAnswer = (order) =>
  json({ ok: true, state: "sold", orderId: order.id, name: order.buyer_name || "", ticket: order.ticket_name || "", quantity: order.quantity, total: Number(order.total) || 0 });

async function startPayment({ request, event, order, buyer, door, channel }) {
  const sale = paidOrder(event, order, buyer, door, packMetadata);
  if (!sale) return fail("This order can't be paid by card here. Please use another way to pay.");
  const page = `${guestBaseUrl(request)}/e/${event.id}`;
  const successUrl = `${page}?session_id={CHECKOUT_SESSION_ID}&pay=${channelParam(channel)}`;
  const expiresAt = Date.now() + SESSION_MS;
  if (channel.kind === "demo") {
    const session = await getDemoStripe().checkout.sessions.create({
      mode: "payment",
      expires_at: Math.floor(expiresAt / 1000),
      line_items: sale.items.map((i) => ({ price_data: { currency: sale.currency, product_data: { name: i.name }, unit_amount: i.amount }, quantity: i.quantity })),
      ...(buyer.email ? { customer_email: buyer.email } : {}),
      success_url: successUrl,
      cancel_url: page,
      metadata: { ...sale.metadata, paymentMode: "demo" },
    });
    return json({ ok: true, state: "waiting", sessionId: session.id, url: session.url, total: order.total });
  }
  const session = await pay.checkout.create({
    organizationId: channel.organizationId,
    projectId: event.projectId,
    reference: event.id,
    lineItems: sale.items,
    currency: sale.currency,
    successUrl,
    cancelUrl: page,
    customerEmail: buyer.email || undefined,
    metadata: sale.metadata,
    expiresAt,
  });
  return json({ ok: true, state: "waiting", sessionId: session.sessionId, url: session.url, total: order.total });
}

// Cash, another terminal, free of charge or a free ticket: nothing is charged, so the order is booked and says how it was settled.
async function recordSale({ request, sb, event, order, buyer, door, saleId }) {
  const earlier = () => orderOf(sb, event.id, "metadata->door->>sale", saleId);
  const before = await earlier();
  if (before) return soldAnswer(before);
  const res = await buyTicket(recordedOrder(event, order, buyer, door), { client: sb });
  if (!res.ok) {
    // A second copy of the same request loses the race on the sale number and answers with the first one's order.
    const booked = await earlier();
    if (booked) return soldAnswer(booked);
    return res.soldOut ? fail("That ticket sold out just now.", 409, { stale: true }) : fail("Couldn't record the sale. Please try again.", 502);
  }
  const base = guestBaseUrl(request);
  const ticketName = order.pricing.ticketName;
  const name = buyer.name || "Walk-in";
  after(async () => {
    if (buyer.email) {
      await sendNewOrderTickets({ orderId: res.orderId, eventId: event.id, to: buyer.email, name: buyer.name, ticketName, quantity: order.qty, total: order.total, eventUrl: `${base}/e/${event.id}` });
      if (order.total > 0) await sendAutomaticInvoice(res.orderId, event.id, base);
    }
    await notifyTicketSold({ eventId: event.id, orderId: res.orderId, buyerName: name, quantity: order.qty, ticketName });
  });
  return soldAnswer({ id: res.orderId, buyer_name: name, ticket_name: ticketName, quantity: order.qty, total: order.total });
}

async function sell({ request, sb, body, event, rules, kiosk, role }) {
  const saleId = UUID_RE.test(String(body.saleId || "")) ? String(body.saleId).toLowerCase() : null;
  if (!saleId) return fail("Reload this page and try again.", 400);
  const comp = !kiosk && body.method === "comp";
  const ticketId = body.ticketId ?? null;
  const order = priceDoorOrder(event, { ticketId, quantity: body.quantity, slotId: body.slotId || null, comp, kiosk });
  if (!order.ok) return fail(order.error, order.status);

  const buyer = cleanBuyer(body);
  const byCard = order.total > 0 && body.method === "online";
  const problem = doorSaleProblem(rules, { methods: doorMethods(rules, { kiosk, online: true }), method: body.method, total: order.total, buyer, kiosk });
  if (problem) return fail(problem, 400);
  const card = byCard ? await cardChannel(event) : {};
  if (card.error) return fail(card.error, card.status || 409);
  // The guest was told a price; a price or tax changed since then has to be shown first.
  if (body.total != null && !(Math.abs(Number(body.total) - order.total) < 0.001)) return fail("The price has changed. Check the new total and try again.", 409, { stale: true });

  const stock = stockProblem(event, { ticketId, qty: order.qty });
  if (stock) return fail(stock, 409, { stale: true });
  const places = await placeProblems(event, [{ ticketId, qty: order.qty }]);
  if (!places) return fail("Couldn't check the seating plan. Please try again.", 503);
  if (places[String(ticketId)]) return fail(places[String(ticketId)], 409, { stale: true });
  if (buyer.email) {
    const { data: refused, error } = await sb.rpc("booking_refusal", { p_event: event.id, p_email: buyer.email, p_kind: "checkout" });
    if (error) throw new Error(`booking_refusal: ${error.message}`);
    if (refused === "blocked") return fail("The organiser has blocked this email address from booking.");
  }

  const door = doorRecord({ method: body.method, total: order.total, comp, staff: role.name, saleId, kiosk });
  return byCard ? startPayment({ request, event, order, buyer, door, channel: card.channel }) : recordSale({ request, sb, event, order, buyer, door, saleId });
}

// Where a card payment stands. The order is only booked from what Stripe itself says about the session.
async function paymentState({ sb, eventId, sessionId, cancel }) {
  if (!SESSION.test(String(sessionId || ""))) return fail("That payment wasn't found.", 404);
  const booked = await orderOf(sb, eventId, "stripe_session_id", sessionId);
  if (booked) return soldAnswer(booked);

  const channel = (await channelForSession(sessionId)) || { kind: "demo" };
  if (channel.kind === "demo" && !isDemoConfigured()) return fail("That payment wasn't found.", 404);
  const { stripe, options } = stripeForChannel(channel);
  let session = await stripe.checkout.sessions.retrieve(sessionId, {}, options);
  if (session.metadata?.eventId !== eventId) return fail("That payment wasn't found.", 404);
  if (cancel && session.status === "open") {
    try {
      session = await stripe.checkout.sessions.expire(sessionId, {}, options);
    } catch {
      // The guest finished paying in the same moment: what Stripe says now decides.
      session = await stripe.checkout.sessions.retrieve(sessionId, {}, options);
    }
  }
  if (session.status === "expired") return json({ ok: true, state: "cancelled" });
  if (session.payment_status !== "paid") return json({ ok: true, state: session.status === "complete" ? "processing" : "waiting" });

  const result = await fulfillPayment(channelParam(channel), sessionId, { source: "return", defer: after, checkoutSession: session });
  if (!result.ok) return result.retry ? json({ ok: true, state: "processing" }) : fail(result.error, 409, { state: "failed" });
  const order = await orderOf(sb, eventId, "stripe_session_id", sessionId);
  return order ? soldAnswer(order) : json({ ok: true, state: "processing" });
}

async function menu({ event, rules, kiosk }) {
  const card = rules.door.online === true ? await cardChannel(event) : {};
  const methods = doorMethods(rules, { kiosk, online: Boolean(card.channel) });
  const places = await placeProblems(event, (event.tickets || []).map((t) => ({ ticketId: t.id, qty: 1 })));
  if (!places) return fail("Couldn't check the seating plan. Please try again.", 503);
  return json({
    ok: true,
    currency: eventCurrency(event),
    methods: DOOR_METHODS.filter((m) => methods.includes(m.value)),
    cardNote: card.error || "",
    test: card.channel?.kind === "demo",
    requireEmail: rules.door.requireEmail === true || kiosk,
    autoCheckin: rules.door.autoCheckin === true,
    ...doorMenu(event, { kiosk, problems: places }),
  });
}

// POST { action: "menu" | "sell" | "status" | "cancel", eventId, code, … }
export async function POST(request) {
  const sb = adminClient();
  if (!sb) return fail("Door sales aren't configured.", 503);
  const body = await request.json().catch(() => null);
  const eventId = String(body?.eventId || "").toLowerCase();
  if (!UUID_RE.test(eventId) || !body?.code) return fail("Missing event or access code.", 400);
  const { action } = body;

  try {
    if (!(await allowHit(sb, limitKey("door", callerKey(request)), 600, 60))) return fail("Too many requests. Wait a minute and try again.", 429);
    const { role, busy } = await checkStaffCode(sb, request, { eventId, code: body.code });
    if (busy) return fail("Too many wrong codes. Wait ten minutes and try again.", 429);
    const kiosk = role?.type === "kiosk";
    if (!kiosk && !(role?.type === "staff" && role.permissions?.canSell === true)) return fail("This access code can't sell tickets.", 403);

    // A payment that already started is always seen through, even if door sales are switched off meanwhile.
    if (action === "status" || action === "cancel") return await paymentState({ sb, eventId, sessionId: body.sessionId, cancel: action === "cancel" });

    const [event, rules] = await Promise.all([getSaleEvent(eventId), sb.rpc("door_rules", { p_event: eventId })]);
    if (rules.error) throw new Error(`door_rules: ${rules.error.message}`);
    if (!event || !rules.data) return fail("Event not found.", 404);
    const closed = closedAtDoor(event, rules.data, { kiosk });
    if (closed) return fail(closed, 409, { closed: true });
    if (action === "menu") return await menu({ event, rules: rules.data, kiosk });
    if (action === "sell") return await sell({ request, sb, body, event, rules: rules.data, kiosk, role });
    return fail("Unknown request.", 400);
  } catch (error) {
    console.error("[door.sale]", error);
    return fail(action === "status" ? "Couldn't check the payment. Trying again." : "Something went wrong. Please try again.", 502);
  }
}
