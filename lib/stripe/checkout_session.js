import { after } from "next/server";
import { METADATA_KEYS, SLOW_METHODS, cardSessionParams, packChecks } from "@geiger/pay";

import { cardRulesFor } from "@/lib/pay/card_rules";
import { channelParam, pay } from "@/lib/pay/server";
import { checkoutBranding } from "@/lib/stripe/branding";
import { getDemoStripe, publishableKey } from "@/lib/stripe/server";

const SESSION_ID = "{CHECKOUT_SESSION_ID}";

async function createDemoSession({ items, discount, currency, email, descriptor, urls, inPage, metadata, expiresAt, cardRules, holdOnly, keepCard, params }) {
  const stripe = getDemoStripe();
  const coupon = discount
    ? await stripe.coupons.create({ amount_off: discount.amountOff, currency, duration: "once", name: discount.name })
    : null;
  const checks = packChecks(cardRules, { holdOnly });
  const session = await stripe.checkout.sessions.create({
    ...params,
    ...cardSessionParams(cardRules, { holdOnly }),
    ...(holdOnly || keepCard ? {} : { excluded_payment_method_types: [...SLOW_METHODS] }),
    mode: "payment",
    ...(expiresAt ? { expires_at: Math.floor(expiresAt / 1000) } : {}),
    line_items: items.map((i) => ({
      price_data: { currency, product_data: { name: i.name }, unit_amount: i.amount },
      quantity: i.quantity,
    })),
    ...(email ? { customer_email: email } : {}),
    ...(inPage ? { ui_mode: "elements", return_url: urls.success } : { success_url: urls.success, cancel_url: urls.cancel }),
    ...(coupon ? { discounts: [{ coupon: coupon.id }] } : {}),
    ...(descriptor || params.payment_intent_data
      ? { payment_intent_data: { ...params.payment_intent_data, ...(descriptor ? { statement_descriptor_suffix: descriptor } : {}) } }
      : {}),
    metadata: { ...metadata, ...(checks ? { [METADATA_KEYS.CHECKS]: checks } : {}) },
  });
  return { sessionId: session.id, url: session.url, clientSecret: session.client_secret };
}

function createConnectedSession({ channel, event, items, discount, currency, email, descriptor, urls, inPage, metadata, expiresAt, cardRules, holdOnly, keepCard, params }) {
  return pay.checkout.create({
    organizationId: channel.organizationId,
    projectId: event.projectId,
    reference: event.id,
    lineItems: items,
    currency,
    ...(inPage ? { uiMode: "elements", returnUrl: urls.success } : { successUrl: urls.success, cancelUrl: urls.cancel }),
    customerEmail: email || undefined,
    discount: discount || undefined,
    statementDescriptorSuffix: descriptor || undefined,
    metadata,
    expiresAt,
    cardRules,
    instantOnly: !keepCard,
    holdOnly,
    sessionParams: params,
  });
}

// Nothing after a '#' reaches the page's query, so the session id must come before any anchor.
function returnUrls(returnUrl, channel) {
  const base = returnUrl.split("#")[0];
  const separator = base.includes("?") ? "&" : "?";
  return {
    // The verify route reads `pay` to know which Stripe account holds the session.
    success: `${base}${separator}session_id=${SESSION_ID}&pay=${channelParam(channel)}`,
    cancel: `${base}${separator}canceled=1`,
  };
}

// The rest of a payment plan is charged to the card used now, so Stripe has to keep it and only cards will do.
const KEEP_CARD = { payment_method_types: ["card"], customer_creation: "always", payment_intent_data: { setup_future_usage: "off_session" } };

// Opens a Stripe Checkout Session for a priced order. Resolves to `{ payment }` for the form in our own page,
// or `{ url, sessionId, pay }` for Stripe's page: when the form can't be used here, or the page asked for it because the form didn't load.
// `holdOnly` puts the card on hold and leaves it there, for a place on the waiting list; `keepCard` saves it for a payment plan.
export async function startStripeCheckout({ inPage = false, askName = false, returnUrl, ...order }) {
  const { channel, event, email } = order;
  const cardRules = await cardRulesFor(event);
  const key = inPage ? publishableKey(channel) : "";
  const urls = returnUrls(returnUrl, channel);
  const create = channel.kind === "demo" ? createDemoSession : createConnectedSession;
  const input = { ...order, cardRules, urls, inPage: Boolean(key) };
  const kept = order.keepCard ? KEEP_CARD : {};

  if (key) {
    const session = await create({ ...input, params: kept });
    if (channel.kind === "connected") {
      // Apple Pay, Google Pay and Link need our domain on the organiser's account; the sale doesn't wait for it.
      after(() =>
        pay.domains
          .ensure(channel.organizationId, new URL(returnUrl).hostname)
          .catch((error) => console.error("[checkout.domain]", error?.message)),
      );
    }
    return {
      payment: {
        clientSecret: session.clientSecret,
        publishableKey: key,
        stripeAccount: channel.stripeAccount || null,
        sessionId: session.sessionId,
        pay: channelParam(channel),
        returnUrl: urls.success.replace(SESSION_ID, session.sessionId),
        hasEmail: Boolean(email),
        billingAddress: cardSessionParams(cardRules).billing_address_collection === "required",
      },
    };
  }

  const params = { ...kept, ...(askName ? { name_collection: { individual: { enabled: true, optional: false } } } : {}) };
  const open = async (extra = {}) => {
    const { url, sessionId } = await create({ ...input, params: { ...params, ...extra } });
    return { url, sessionId, pay: channelParam(channel) };
  };
  const branding = checkoutBranding(event.pageDesign);
  if (!branding) return open();
  try {
    return await open({ branding_settings: branding });
  } catch (error) {
    console.warn(`[checkout.create] branding rejected for event ${event.id}, retrying unbranded:`, error?.message);
    return open();
  }
}
