import { providerInfo } from "@geiger/pay";

import { paymentView } from "@/lib/checkout/payment_view";
import { eventCurrency } from "@/lib/events/currencies";
import { cardRulesFor } from "@/lib/pay/card_rules";
import { pay } from "@/lib/pay/server";
import { startStripeCheckout } from "@/lib/stripe/checkout_session";

const DAY_MS = 86_400_000;

// Nothing after a '#' reaches the page's query, so the payment has to come before any anchor.
function backTo(returnUrl, provider) {
  const base = returnUrl.split("#")[0];
  return `${base}${base.includes("?") ? "&" : "?"}session_id={PAYMENT_ID}&pay=${provider}`;
}

// Square never checks street addresses, and the card rules page says so, so that rule only counts for Stripe.
async function rulesFor(event) {
  const rules = await cardRulesFor(event);
  return { ...rules, checks: { ...rules.checks, line1: "off" } };
}

async function startGatewayCheckout({ channel, event, items, discount, currency, email, descriptor, metadata, returnUrl, holdOnly, expiresAt }) {
  const { provider, organizationId } = channel;
  try {
    const { form } = await pay.gateway(provider).payments.open({
      organizationId,
      projectId: event.projectId,
      reference: event.id,
      amount: items.reduce((sum, item) => sum + item.amount * item.quantity, 0) - (discount?.amountOff || 0),
      currency,
      description: items[0].name,
      email: email || undefined,
      metadata,
      rules: await rulesFor(event),
      returnUrl: backTo(returnUrl, provider),
      statement: descriptor || undefined,
      expiresAt,
      // A place on the waiting list keeps its hold as long as the provider can; a sale is charged within moments.
      holdMs: holdOnly ? providerInfo(provider).holdDays * DAY_MS : undefined,
    });
    return paymentView(provider, form);
  } catch (error) {
    if (error?.code !== "not_supported") throw error;
    // Written for the organiser, e.g. about their Square location's currency; the buyer only needs to know it isn't them.
    console.error(`[checkout.${provider}]`, event.id, error.message);
    const publicMessage =
      currency === eventCurrency(event)
        ? "The organiser's payment account can't take this order. Please contact them to buy tickets."
        : `This order can't be paid in ${currency.toUpperCase()}. Please go back and choose another currency.`;
    throw Object.assign(error, { status: 409, publicMessage });
  }
}

const start = async ({ channel, ...order }) =>
  channel.kind === "gateway" ? { payment: await startGatewayCheckout({ ...order, channel }) } : startStripeCheckout({ ...order, channel });

// PayPal checks the card payment beside it before it's charged (see payments.js), so without knowing which one it isn't offered.
async function besideCard(paypal, card) {
  try {
    await pay.gateway(paypal.pay).payments.annotate(paypal.sessionId, { beside: `${card.pay}:${card.sessionId}` });
    return paypal;
  } catch (error) {
    console.error("[checkout.also]", error?.message);
    return null;
  }
}

// Opens a payment for a priced order with whoever takes this event's money (see channel.js). Resolves to { payment } for the
// form in our own page, with { paypal } beside it when that is offered too, or { url, sessionId, pay } for Stripe's page.
export async function startCheckout({ also = null, ...order }) {
  const [main, beside] = await Promise.allSettled([start(order), also && order.inPage ? startGatewayCheckout({ ...order, channel: also }) : null]);
  if (beside.status === "rejected") console.error("[checkout.also]", beside.reason?.message);
  const paypal = beside.status === "fulfilled" ? beside.value : null;
  if (main.status === "rejected") {
    if (paypal) return { payment: paypal };
    throw main.reason;
  }
  const offered = main.value.payment && paypal ? await besideCard(paypal, main.value.payment) : null;
  return offered ? { ...main.value, paypal: offered } : main.value;
}
