import { after } from "next/server";
import { METADATA_KEYS, SLOW_METHODS, cardSessionParams, packChecks } from "@geiger/pay";

import { cardRulesFor } from "@/lib/pay/card_rules";
import { channelParam, pay } from "@/lib/pay/server";
import { checkoutBranding } from "@/lib/stripe/branding";
import { getDemoStripe, publishableKey } from "@/lib/stripe/server";

const SESSION_ID = "{CHECKOUT_SESSION_ID}";

async function createDemoSession({ items, discount, currency, email, descriptor, urls, inPage, metadata, expiresAt, cardRules, params }) {
  const stripe = getDemoStripe();
  const coupon = discount
    ? await stripe.coupons.create({ amount_off: discount.amountOff, currency, duration: "once", name: discount.name })
    : null;
  const checks = packChecks(cardRules);
  const session = await stripe.checkout.sessions.create({
    ...params,
    ...cardSessionParams(cardRules),
    excluded_payment_method_types: [...SLOW_METHODS],
    mode: "payment",
    ...(expiresAt ? { expires_at: Math.floor(expiresAt / 1000) } : {}),
    line_items: items.map((i) => ({
      price_data: { currency, product_data: { name: i.name }, unit_amount: i.amount },
      quantity: i.quantity,
    })),
    ...(email ? { customer_email: email } : {}),
    ...(inPage ? { ui_mode: "elements", return_url: urls.success } : { success_url: urls.success, cancel_url: urls.cancel }),
    ...(coupon ? { discounts: [{ coupon: coupon.id }] } : {}),
    ...(descriptor ? { payment_intent_data: { statement_descriptor_suffix: descriptor } } : {}),
    metadata: { ...metadata, ...(checks ? { [METADATA_KEYS.CHECKS]: checks } : {}) },
  });
  return { sessionId: session.id, url: session.url, clientSecret: session.client_secret };
}

function createConnectedSession({ channel, event, items, discount, currency, email, descriptor, urls, inPage, metadata, expiresAt, cardRules, params }) {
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
    instantOnly: true,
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

// Opens a Stripe Checkout Session for a priced order. Resolves to `{ payment }` for the form in our own page,
// or `{ url }` for Stripe's page: when the form can't be used here, or the page asked for it because the form didn't load.
export async function startCheckout({ inPage = false, askName = false, returnUrl, ...order }) {
  const { channel, event, email } = order;
  const cardRules = await cardRulesFor(event);
  const key = inPage ? publishableKey(channel) : "";
  const urls = returnUrls(returnUrl, channel);
  const create = channel.kind === "demo" ? createDemoSession : createConnectedSession;
  const input = { ...order, cardRules, urls, inPage: Boolean(key) };

  if (key) {
    const session = await create({ ...input, params: {} });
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

  const params = askName ? { name_collection: { individual: { enabled: true, optional: false } } } : {};
  const branding = checkoutBranding(event.pageDesign);
  if (!branding) return { url: (await create({ ...input, params })).url };
  try {
    return { url: (await create({ ...input, params: { ...params, branding_settings: branding } })).url };
  } catch (error) {
    console.warn(`[checkout.create] branding rejected for event ${event.id}, retrying unbranded:`, error?.message);
    return { url: (await create({ ...input, params })).url };
  }
}
