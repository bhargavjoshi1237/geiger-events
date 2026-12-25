import { after, NextResponse } from "next/server";
import { fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { getDemoStripe, isDemoConfigured, isStripeConfigured } from "@/lib/stripe/server";
import { checkoutBranding } from "@/lib/stripe/branding";
import { channelParam, pay, saleChannel } from "@/lib/pay/server";
import { validateEventDiscount, discountBase } from "@/lib/supabase/discounts";
import { heldBooths, heldSeats, mapSections, rowState, sectionPaint, soldSeatRows } from "@/lib/supabase/held_inventory";
import { priceCheckout } from "@/lib/events/checkout_pricing";
import { donationEnabled, donationProblem } from "@/lib/events/donation";
import { eventSlots, slotBookingRequired } from "@/lib/events/slots";
import { eventBundles } from "@/lib/events/bundles";
import { buyerCurrencies, convertMinor, eventCurrency } from "@/lib/events/currencies";
import { earlybirdTakesCodes } from "@/lib/events/earlybird";
import { groupConfig, groupDiscountAmount, isGroupQty, orderLimitMessage } from "@/lib/events/group";
import { planFor } from "@/lib/events/payment_plan";
import { bookingQuote, buildQuote, major, orderRecord, storedQuote, stripeLines } from "@/lib/events/quote";
import { bookingRefusal } from "@/lib/events/page_access/server";
import { getSaleEvent } from "@/lib/events/sale_event";
import { checkSaleForm } from "@/lib/events/sale_form";
import { ticketRulesProblem } from "@/lib/events/ticket_rules";
import { memberAtCheckout } from "@/lib/memberships/at_checkout";
import { noteVisitor } from "@/lib/advertising/attribution";
import { recordAffiliateSale } from "@/lib/orders/affiliate";
import { buyerLimitProblem } from "@/lib/orders/buyer_limit";
import { groupApproval, recordGroupOrder } from "@/lib/orders/group_requests";
import { expressConfig } from "@/lib/events/express_checkout";
import { requiresApproval } from "@/lib/events/approval";
import { ownReturnUrl } from "@/lib/net/return_url";
import { accessProblem, hasStock, orderLimit, releaseProblem, salesClosed } from "@/lib/events/sale_checks";
import { eventLevels } from "@/lib/seating/levels";
import { strandedMessage, strandedSeats } from "@/lib/seating/singles";
import { seatedSales, seatlessProblem, soldOnMap, ticketPlaces } from "@/lib/seating/zones";
import { fileOrderRegistration, sendNewOrderTickets } from "@/lib/stripe/fulfill-checkout";
import { emailPattern } from "@/lib/portal/email_pattern";
import { packSeats } from "@/lib/stripe/line_metadata";
import { packMetadata } from "@/lib/stripe/metadata_chunks";
import { adminClient } from "@/lib/supabase/admin";
import { buyTicket } from "@/lib/supabase/orders";

// @geiger/pay silently drops app metadata past this many keys, and a dropped one could lose the buyer's seats or answers.
const MAX_METADATA_KEYS = 44;
const TOO_LONG = { error: "Your answers are too long to send with this order. Please shorten them and try again." };

// Add-ons as named lines at the server's prices; one "Add-ons" line when they don't add up to the charge.
function addonLineItems({ currency, qty, addonUnit, purchasables, selections, slot }) {
  const unit = toMinorUnits(addonUnit, currency);
  if (unit <= 0) return [];

  const items = [];
  for (const p of purchasables || []) {
    const amount = toMinorUnits(p.price, currency);
    if (amount > 0) items.push({ name: p.name, amount, quantity: p.quantity * qty });
  }
  for (const o of selections || []) {
    for (const c of o.choices) {
      const amount = toMinorUnits(c.price, currency);
      if (amount > 0) items.push({ name: o.offering ? `${o.offering}: ${c.label}` : c.label, amount, quantity: qty });
    }
  }
  const slotAmount = toMinorUnits(Number(slot?.priceDelta) || 0, currency);
  if (slotAmount > 0) items.push({ name: slot.label ? `Time slot: ${slot.label}` : "Time slot", amount: slotAmount, quantity: qty });

  const itemized = items.reduce((sum, i) => sum + i.amount * i.quantity, 0);
  const lines = itemized === unit * qty ? items : [{ name: "Add-ons", amount: unit, quantity: qty }];
  return lines.map((i) => ({ ...i, name: String(i.name || "Add-on").slice(0, 250) }));
}

// Stripe keeps a session payable for 24 hours; held seats and booths are only kept for 40 minutes, so theirs closes first.
const HELD_SESSION_MS = 31 * 60_000;

// On an approval event only a guest the organiser has approved may order; the page's own flag can't be trusted.
async function isApprovedGuest(eventId, email) {
  if (!email) return false;
  const { data, error } = await adminClient()
    .from("registrations")
    .select("id")
    .eq("event_id", eventId)
    .ilike("email", emailPattern(email))
    .in("status", ["Confirmed", "Checked-in"])
    .is("deleted_at", null)
    .limit(1);
  if (error) throw new Error(`Load registration: ${error.message}`);
  return data.length > 0;
}

// An order without a seat hold can't be for chairs, and has to fit the standing zones its ticket opens. buy_ticket repeats the capacity check under a lock.
async function checkSeatless(event, { ticketId, bundleId, qty }) {
  if (!soldOnMap(event, { id: ticketId, bundleId })) return null;
  const { seatMapId, sectionTiers, levels } = event.seating;
  const unread = { error: "Couldn't check the seating plan. Please try again.", status: 503 };

  const sections = await mapSections(seatMapId);
  if (!sections) return unread;
  const bundle = bundleId ? eventBundles(event).find((b) => String(b.id) === String(bundleId)) : null;
  const lines = bundle
    ? bundle.items.map((item) => ({ ticketId: item.ticketId, qty: item.qty * qty }))
    : [{ ticketId, qty }];

  const seatedByTicket = {};
  for (const id of new Set(lines.map((line) => String(line.ticketId)))) {
    if (!ticketPlaces(sections, sectionTiers, id).standing.length) continue;
    const rows = await soldSeatRows(event.id, id);
    if (!rows) return unread;
    seatedByTicket[id] = seatedSales(rows);
  }
  const error = seatlessProblem({
    sections,
    sectionTiers,
    levels,
    lines,
    ticketSold: event.ticketSold,
    seatedByTicket,
    bundle: Boolean(bundle),
  });
  return error ? { error, status: 409 } : null;
}

// The shape of a seat map, which its percent coordinates need before distances mean anything; null when it can't be read.
async function mapAspect(seatMapId) {
  try {
    const { data, error } = await adminClient().from("seat_maps").select("config").eq("id", seatMapId).maybeSingle();
    if (!error && data) return data.config?.aspect || "16/10";
    console.error("[checkout.map]", error?.message || "seat map not found");
  } catch (e) {
    console.error("[checkout.map]", e);
  }
  return null;
}

// On an event that allows no lone seats, a choice can't leave one empty chair by itself. The page says so too, but it can be skipped.
async function checkLoneSeats(event, chosenIds, token) {
  const { seatMapId } = event.seating;
  const [seats, sections, aspect] = await Promise.all([
    rowState(event.id, chosenIds, token),
    mapSections(seatMapId),
    mapAspect(seatMapId),
  ]);
  if (!seats || !sections || !aspect) return { error: "Couldn't check the seats next to yours. Please try again.", status: 503 };
  const error = strandedMessage(strandedSeats({ seats, sections, chosenIds, isOpen: (seat) => seat.open, aspect }));
  return error ? { error, status: 409 } : null;
}

// Nothing to pay: book the tickets here, so the browser never writes an order itself.
async function bookFreeOrder({ event, order, group, registration, eventUrl, affiliateRef }) {
  const res = await buyTicket(order, { client: adminClient() });
  if (!res.ok) {
    return NextResponse.json(
      { error: res.soldOut ? "Sorry, these tickets just sold out." : "Something went wrong processing your order. Please try again." },
      { status: res.soldOut ? 409 : 502 },
    );
  }
  if (res.created && res.orderId) {
    after(async () => {
      await recordAffiliateSale({ orderId: res.orderId, ref: affiliateRef, code: order.discountCode });
      await sendNewOrderTickets({
        orderId: res.orderId,
        eventId: event.id,
        to: order.email,
        name: order.name,
        ticketName: order.ticket,
        quantity: order.quantity,
        total: 0,
        eventUrl,
      });
    });
  }
  if (res.created && res.orderId && group) after(() => recordGroupOrder(event, { ...group, orderId: res.orderId }));
  const filed = registration ? await fileOrderRegistration({ event, ...registration }) : null;
  return NextResponse.json({ ...res, free: true, status: filed?.status || "Confirmed" });
}

async function createDemoSession({ coupon, items, currency, email, descriptor, successUrl, cancelUrl, metadata, expiresAt, extraParams }) {
  const session = await getDemoStripe().checkout.sessions.create({
    ...extraParams,
    mode: "payment",
    ...(expiresAt ? { expires_at: Math.floor(expiresAt / 1000) } : {}),
    line_items: items.map((i) => ({
      price_data: { currency, product_data: { name: i.name }, unit_amount: i.amount },
      quantity: i.quantity,
    })),
    ...(email ? { customer_email: email } : {}),
    success_url: successUrl,
    cancel_url: cancelUrl,
    ...(coupon ? { discounts: [{ coupon: coupon.id }] } : {}),
    ...(descriptor || extraParams.payment_intent_data
      ? { payment_intent_data: { ...extraParams.payment_intent_data, ...(descriptor ? { statement_descriptor_suffix: descriptor } : {}) } }
      : {}),
    metadata,
  });
  return session.url;
}

async function createConnectedSession({ channel, event, discount, items, currency, email, descriptor, successUrl, cancelUrl, metadata, expiresAt, extraParams }) {
  const result = await pay.checkout.create({
    organizationId: channel.organizationId,
    projectId: event.projectId,
    reference: event.id,
    lineItems: items,
    currency,
    successUrl,
    cancelUrl,
    customerEmail: email || undefined,
    discount: discount || undefined,
    statementDescriptorSuffix: descriptor || undefined,
    metadata,
    expiresAt,
    sessionParams: extraParams,
  });
  return result.url;
}

function discountName({ appliedCode, quote }) {
  const { code, group, member } = quote.reductions;
  const parts = [code > 0 ? `Code ${appliedCode}` : "", group > 0 ? "Group discount" : "", member > 0 ? "Member discount" : ""].filter(Boolean);
  // Stripe allows 40 characters.
  const name = parts.join(" + ");
  return name && name.length <= 40 ? name : "Discount";
}

export async function POST(request) {
  if (!adminClient()) {
    return NextResponse.json({ error: "Ticket sales aren't configured." }, { status: 503 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Prices, add-on totals and ticket names the browser sends are ignored: priceCheckout reads them from the event.
  const {
    eventId,
    ticketId: askedTicketId = null,
    seatTickets = null,
    quantity,
    name = "",
    email = "",
    selections = null,
    purchasables = null,
    slotId = null,
    discountCode = null,
    donation = 0,
    attendees = null,
    bundleId = null,
    accessCode = null,
    answers = null,
    formCode = "",
    clientRef = null,
    seatToken = null,
    boothToken = null,
    express = false,
    shownTotal = null,
    termsAcceptedAt = null,
    payInParts = false,
    payCurrency = null,
  } = body || {};
  const returnUrl = ownReturnUrl(request, body?.returnUrl);
  // Whose link brought the buyer. It is only looked up once the order is complete.
  const affiliateRef = typeof body?.affiliateRef === "string" ? body.affiliateRef.trim().slice(0, 100) : "";

  if (!eventId || !returnUrl) {
    return NextResponse.json({ error: "Missing checkout details." }, { status: 400 });
  }
  let event;
  let member = null;
  try {
    event = await getSaleEvent(eventId);
    if (event) member = await memberAtCheckout(event);
  } catch (e) {
    console.error("[checkout.rules]", e);
    return NextResponse.json({ error: "Couldn't check this event's ticket rules. Please try again." }, { status: 503 });
  }
  if (!event) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  // The page's lock, blocked contacts and the form's own rules. Without an answer nothing is sold.
  try {
    const refusal = await bookingRefusal(request, eventId, { email, guests: Array.isArray(attendees) ? attendees.map((a) => a?.email) : [], kind: "checkout" });
    if (refusal) return NextResponse.json({ error: refusal.error, code: refusal.code }, { status: refusal.status });
  } catch (e) {
    console.error("[checkout.refusal]", e);
    return NextResponse.json({ error: "Couldn't check whether you can book this event. Please try again." }, { status: 503 });
  }

  const closed = salesClosed(event);
  if (closed) return NextResponse.json({ error: closed }, { status: 409 });

  // Seated and booth orders book every live hold on their token, so the charge counts those holds, not the quantity sent.
  const seats = seatToken ? await heldSeats(eventId, seatToken) : null;
  const booths = !seatToken && boothToken ? await heldBooths(eventId, boothToken) : null;
  if ((seatToken && !seats) || (!seatToken && boothToken && !booths)) {
    return NextResponse.json({ error: "Couldn't check your held seats or booths. Please try again." }, { status: 503 });
  }

  // Which tickets a seat sells under depends on where the price levels are painted; events without levels have no paint.
  const paint = seats && eventLevels(event.seating).length ? await sectionPaint(eventId, seats.map((seat) => seat.sectionId)) : [];
  if (!paint) {
    return NextResponse.json({ error: "Couldn't check the prices of your seats. Please try again." }, { status: 503 });
  }

  const pricing = priceCheckout(
    event,
    { ticketId: askedTicketId, seatTickets, bundleId, quantity, slotId, selections, purchasables, attendees },
    { seats, booths, paint, isMember: Boolean(member) },
  );
  if (!pricing.ok) {
    return NextResponse.json({ error: pricing.error }, { status: pricing.status });
  }
  // `lines` is set only when the order mixes ticket types, and then there is no single ticketId.
  const { ticketId, lines, price, qty, addonUnit: addons, unitPrice: effUnit, ticketSubtotal } = pricing;
  const ticketIds = lines ? lines.map((line) => line.ticketId) : [ticketId];
  const attendeeList = pricing.attendees;
  const bookable = eventSlots(event, lines ? { ticketIds } : { ticketId });
  if (!pricing.slot && !bundleId && slotBookingRequired(event)) {
    if (bookable.some((s) => s.enabled)) return NextResponse.json({ error: "Please choose a time slot." }, { status: 400 });
    // Tickets that share no slot can't go in one order, or it would skip the slots' limits.
    if (lines?.some((line) => eventSlots(event, { ticketId: line.ticketId }).some((s) => s.enabled))) {
      return NextResponse.json({ error: "Those tickets have different time slots. Please book them in separate orders." }, { status: 409 });
    }
  }
  const donationAmount = !bundleId && donationEnabled(event) ? Math.max(0, Number(donation) || 0) : 0;
  const donationError = !bundleId && donationEnabled(event) ? donationProblem(event, donationAmount) : "";
  if (donationError) return NextResponse.json({ error: donationError }, { status: 400 });

  // Express Lane leaves name and email to Stripe; only an event that turned it on may skip them.
  const expressCfg = express ? expressConfig(event) : null;
  if (express && !expressCfg.enabled) {
    return NextResponse.json({ error: "Express checkout isn't available." }, { status: 400 });
  }
  if (!express && (!email || !email.includes("@"))) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  }
  if (email && !email.includes("@")) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  }
  // buy_ticket compares one code, so a list of them would only fail after the buyer has paid.
  const locked = accessProblem(event, ticketIds, typeof accessCode === "string" ? accessCode : "");
  if (locked) return NextResponse.json({ error: locked }, { status: 403 });

  const needsApproval = requiresApproval(event);
  // An approved guest answered the form when they asked for a place.
  let formAnswers = null;
  if (!needsApproval) {
    try {
      const form = await checkSaleForm(request, event, { answers, formCode });
      if (form.error) return NextResponse.json({ error: form.error }, { status: form.status });
      formAnswers = form.answers;
    } catch (e) {
      console.error("[checkout.form]", e);
      return NextResponse.json({ error: "Couldn't check your answers. Please try again." }, { status: 503 });
    }
  }
  const formId = event.registrationForm?.id || null;
  // Ties the order that follows to the tracked link this visit came from. It never throws.
  await noteVisitor(request, { eventId, email });

  if (needsApproval) {
    let approved;
    try {
      approved = await isApprovedGuest(event.id, email);
    } catch (e) {
      console.error("[checkout.approval]", e);
      return NextResponse.json({ error: "Couldn't check your approval. Please try again." }, { status: 503 });
    }
    if (!approved) {
      return NextResponse.json(
        { error: "The organiser approves guests for this event. Use the email address you were approved with, or request a place first." },
        { status: 403 },
      );
    }
  }

  // A ticket type's sales window holds inside a bundle too; its order limits only count for the ticket on its own.
  const bundle = bundleId ? eventBundles(event).find((b) => String(b.id) === String(bundleId)) : null;
  const ruled = bundle
    ? bundle.items.map((item) => ({ ticketId: item.ticketId, qty: item.qty * qty }))
    : lines || [{ ticketId, name: pricing.ticketName, qty }];
  const ruleProblem = ticketRulesProblem(event, ruled, new Date(), { headStartHours: member?.headStartHours || 0, limits: !bundle && !booths });
  if (ruleProblem) return NextResponse.json({ error: ruleProblem }, { status: 409 });

  const limit = bundleId ? 10 : orderLimit(event, ticketIds);
  if (!booths && qty > limit) {
    return NextResponse.json({ error: orderLimitMessage(limit) }, { status: 400 });
  }
  const places = ruled.reduce((sum, line) => sum + line.qty, 0);
  try {
    const overLimit = await buyerLimitProblem(event, { email, qty: places });
    if (overLimit) return NextResponse.json({ error: overLimit }, { status: 409 });
  } catch (e) {
    console.error("[checkout.buyerLimit]", e);
    return NextResponse.json({ error: "Couldn't check your earlier orders. Please try again." }, { status: 503 });
  }
  if (!hasStock(event, { ticketId, bundleId, qty, lines })) {
    return NextResponse.json({ error: "There aren't enough tickets left for this order." }, { status: 409 });
  }
  if (seats && event.seating?.noSingles) {
    const refused = await checkLoneSeats(event, seats.map((seat) => seat.seatId), seatToken);
    if (refused) return NextResponse.json({ error: refused.error }, { status: refused.status });
  }
  if (!seats && !booths) {
    const refused = await checkSeatless(event, { ticketId, bundleId, qty });
    if (refused) return NextResponse.json({ error: refused.error }, { status: refused.status });
  }

  // The waves on sale have to cover the order before Stripe starts; buy_ticket checks again under a lock.
  const waveClosed = bundleId ? "" : releaseProblem(event, lines || [{ ticketId, qty }]);
  if (waveClosed) return NextResponse.json({ error: waveClosed }, { status: 409 });

  let discountAmount = 0;
  let applied = null;
  if (discountCode && !bundleId && earlybirdTakesCodes(event)) {
    const appliesTo = event.discountSettings?.appliesTo || "order";
    const base = discountBase({ price: effUnit, qty, addonUnit: addons }, appliesTo);
    // The database's own amount is charged, so Stripe takes exactly what buy_ticket records.
    const dres = await validateEventDiscount(eventId, discountCode, lines ? { lines, addonUnit: addons } : { ticketId, qty, base });
    if (dres.ok) {
      discountAmount = dres.amount;
      if (discountAmount > 0) {
        applied = {
          id: dres.id, code: dres.code, type: dres.discountType, value: dres.value,
          applyPer: dres.applyPer, ruleId: dres.ruleId, rule: dres.ruleLabel, matched: dres.matched,
        };
      }
    }
  }
  const appliedCode = applied?.code || null;

  const groupAmount = attendeeList ? groupDiscountAmount(event, effUnit * qty) : 0;
  const paymentsCfg = event.payments || {};
  const currency = eventCurrency(event);
  const quote = buildQuote(event, {
    currency,
    ticketSubtotal,
    addonUnit: addons,
    qty,
    codeAmount: discountAmount,
    groupAmount,
    donation: donationAmount,
    member,
  });
  const total = major(quote, quote.total);

  // A code that ran out or an early-bird price that ended must never turn into a bigger charge than the buyer agreed to.
  // One cent is allowed for rounding, counted in whole cents because 20.02 - 20.01 is a little more than 0.01.
  if (shownTotal != null && Math.round((total - Number(shownTotal)) * 100) > 1) {
    return NextResponse.json(
      { error: "The price of this order has changed since you opened the page. Please refresh it and check the new total." },
      { status: 409 },
    );
  }

  // The organiser looks at large group orders first, when the event asks for that.
  const isGroupOrder = !bundleId && !lines && isGroupQty(event, ticketId, qty);
  let groupRequestId = null;
  if (isGroupOrder && groupConfig(event).requireApproval) {
    try {
      const approval = await groupApproval(event, { name, email, ticketName: pricing.ticketName, qty, total });
      if (!approval.approved) return NextResponse.json({ pending: true, message: approval.message });
      groupRequestId = approval.id;
    } catch (e) {
      console.error("[checkout.group]", e);
      return NextResponse.json({ error: "Couldn't check your group order. Please try again." }, { status: 503 });
    }
  }

  const record = orderRecord(quote, {
    event,
    qty,
    unit: effUnit,
    lines,
    earlybird: pricing.earlybird,
    discount: applied,
    group: groupAmount > 0 ? { discountPercent: groupConfig(event).discountPercent } : null,
    member,
  });
  const forBooking = {
    unit: effUnit,
    record,
    bundle: bundle ? { id: bundle.id, name: bundle.name, items: bundle.items, pricingMode: "fixed", price } : null,
  };

  if (total <= 0) {
    if (!email) return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
    return bookFreeOrder({
      event,
      order: {
        eventId,
        name,
        email,
        ticket: pricing.ticketName,
        ticketId,
        lines,
        price,
        quantity: qty,
        addons,
        selections: pricing.selections,
        purchasables: pricing.purchasables,
        slot: pricing.slot,
        slotId: pricing.slot?.id ?? null,
        discountCode: appliedCode,
        attendees: attendeeList,
        bundleId,
        accessCode,
        seatIds: seats?.map((seat) => seat.seatId) ?? null,
        seatToken,
        boothIds: booths?.map((booth) => booth.boothId) ?? null,
        boothToken,
        quote: bookingQuote(storedQuote(quote, forBooking), attendeeList),
      },
      group: isGroupOrder ? { id: groupRequestId, name, email, qty, total } : null,
      registration: needsApproval ? null : { formId, name, email, quantity: qty, answers: formAnswers, clientRef },
      eventUrl: returnUrl.split(/[?#]/)[0],
      affiliateRef,
    });
  }

  if (!isStripeConfigured() && !isDemoConfigured()) {
    return NextResponse.json({ error: "Online payments aren't configured." }, { status: 503 });
  }
  if (paymentsCfg.enabled === false) {
    return NextResponse.json(
      { error: "Online payments are disabled for this event." },
      { status: 400 },
    );
  }

  let route;
  try {
    route = await saleChannel(event.projectId);
  } catch (e) {
    console.error("[checkout.channel]", e);
    return NextResponse.json({ error: "Couldn't start checkout." }, { status: 502 });
  }
  if (route.error) return NextResponse.json({ error: route.error }, { status: route.status });
  const { channel } = route;

  const plan = payInParts ? planFor(event, quote.total) : null;
  if (payInParts && (!plan || attendeeList)) {
    return NextResponse.json({ error: "This order can't be paid in parts. Please pay it in full." }, { status: 409 });
  }
  const other = payCurrency && payCurrency !== currency ? buyerCurrencies(event).find((c) => c.code === payCurrency) : null;
  if (payCurrency && payCurrency !== currency && (!other || plan)) {
    return NextResponse.json(
      { error: plan ? "Payment plans are charged in the event's own currency." : "That currency isn't available any more. Please choose another." },
      { status: 409 },
    );
  }

  let items = stripeLines(quote, {
    eventName: event.name,
    tickets: lines || [{ name: pricing.ticketName, unit: effUnit, qty }],
    addons: addonLineItems({
      currency,
      qty,
      addonUnit: addons,
      purchasables: pricing.purchasables,
      selections: pricing.selections,
      slot: pricing.slot,
    }),
    donationName: event.donation?.cause ? `Donation — ${event.donation.cause}` : "Donation",
  });
  // A deposit and a converted price are one line each, so no rounding can make the parts differ from the whole.
  const orderName = `${pricing.ticketName}${qty > 1 && !lines ? ` × ${qty}` : ""} — ${event.name}`.slice(0, 220);
  const chargeCurrency = other ? other.code : currency;
  let charge = null;
  if (plan) items = [{ name: `Deposit: ${orderName}`, amount: plan.deposit, quantity: 1 }];
  if (other) {
    const amount = convertMinor(quote.total, currency, other);
    charge = { currency: other.code, amount: fromMinorUnits(amount, other.code), rate: other.rate };
    items = [{ name: orderName, amount, quantity: 1 }];
  }

  const descriptor = (paymentsCfg.statementDescriptor || "")
    .replace(/[^a-zA-Z0-9 ]/g, "")
    .slice(0, 22)
    .trim();

  const extraMeta = packMetadata("extra", {
    selections: pricing.selections,
    purchasables: pricing.purchasables,
    slot: pricing.slot,
    answers: formAnswers,
    formId,
  });
  const attendeesMeta = packMetadata("attendees", attendeeList);
  // Exactly the places this price covers: the buyer can hold others on the same token before the payment is booked.
  const seatsMeta = packSeats(seats?.map((seat) => seat.seatId), lines);
  const boothsMeta = packMetadata("boothIds", booths?.map((booth) => booth.boothId));
  const quoteMeta = packMetadata("quote", storedQuote(quote, { ...forBooking, plan, charge }));
  if (!extraMeta || !attendeesMeta || !seatsMeta || !boothsMeta || !quoteMeta) {
    return NextResponse.json(TOO_LONG, { status: 400 });
  }

  // Stripe has no negative items, so everything that lowers the price comes off as one discount.
  const discount = quote.off > 0 && !plan && !other ? { amountOff: quote.off, name: discountName({ appliedCode, quote }) } : null;

  try {
    // Nothing after a '#' reaches the page's query, so the session id must come before any anchor.
    const returnBase = returnUrl.split("#")[0];
    const separator = returnBase.includes("?") ? "&" : "?";
    const metadata = {
      eventId,
      ...seatsMeta,
      ...boothsMeta,
      // Cut by whole characters to fit Stripe's 500; a mixed order's full name is rebuilt from its lines.
      ticketName: [...(pricing.ticketName || "General Admission")].slice(0, 250).join(""),
      ticketId: ticketId != null ? String(ticketId) : "",
      slotId: pricing.slot ? String(pricing.slot.id) : "",
      discountCode: appliedCode || "",
      price: String(price),
      quantity: String(qty),
      addons: String(addons),
      donation: String(donationAmount),
      bundleId: bundleId || "",
      accessCode: accessCode || "",
      name,
      email,
      skipReg: needsApproval ? "1" : "",
      clientRef: clientRef || "",
      seatToken: seatToken || "",
      boothToken: boothToken || "",
      express: express ? "1" : "",
      groupRequest: isGroupOrder ? groupRequestId || "new" : "",
      termsAck: termsAcceptedAt ? String(termsAcceptedAt).slice(0, 40) : "",
      ...attendeesMeta,
      ...extraMeta,
      ...quoteMeta,
      ...(channel.kind === "demo" ? { paymentMode: "demo" } : {}),
      ...(affiliateRef ? { affiliateRef } : {}),
    };
    if (Object.keys(metadata).length > MAX_METADATA_KEYS) return NextResponse.json(TOO_LONG, { status: 400 });
    const checkout = {
      channel,
      event,
      discount,
      items,
      currency: chargeCurrency,
      email,
      descriptor,
      metadata,
      expiresAt: seatToken || boothToken ? Date.now() + HELD_SESSION_MS : undefined,
      // The verify route reads `pay` to know which Stripe account holds the session.
      successUrl: `${returnBase}${separator}session_id={CHECKOUT_SESSION_ID}&pay=${channelParam(channel)}`,
      cancelUrl: `${returnBase}${separator}canceled=1`,
      extraParams: {
        ...(expressCfg?.collectName && !name ? { name_collection: { individual: { enabled: true, optional: false } } } : {}),
        // Later payments are charged to the card used now, so Stripe has to keep it and only cards will do.
        ...(plan
          ? { payment_method_types: ["card"], customer_creation: "always", payment_intent_data: { setup_future_usage: "off_session" } }
          : {}),
      },
    };

    let create = createConnectedSession;
    if (channel.kind === "demo") {
      const coupon = discount
        ? await getDemoStripe().coupons.create({
            amount_off: discount.amountOff,
            currency: chargeCurrency,
            duration: "once",
            name: discount.name,
          })
        : null;
      create = (input) => createDemoSession({ ...input, coupon });
    }

    const branding = checkoutBranding(event.pageDesign);
    let url;
    try {
      url = await create(
        branding ? { ...checkout, extraParams: { ...checkout.extraParams, branding_settings: branding } } : checkout,
      );
    } catch (e) {
      if (!branding) throw e;
      console.warn(
        `[checkout.create] branding rejected for event ${eventId} — retrying unbranded:`,
        e?.message,
      );
      url = await create(checkout);
    }
    return NextResponse.json({ url });
  } catch (e) {
    console.error("[checkout.create]", e);
    return NextResponse.json({ error: "Couldn't start checkout." }, { status: 502 });
  }
}
