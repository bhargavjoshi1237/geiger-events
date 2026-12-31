import { PAYMENT_METHODS, providerInfo } from "@geiger/pay";

import { isGateway } from "../pay/gateway_names.js";

const words = (code) => code.replace(/_/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

function gatewayView(details) {
  const { card, method, amount, currency } = details;
  return {
    capturedAt: details.capturedAt || null,
    amount: typeof amount === "number" ? amount : null,
    currency: currency || "usd",
    method: PAYMENT_METHODS.find((item) => item.id === method)?.label || (method ? words(method) : null),
    card: card?.last4 ? `${words(card.brand || "card")} •••• ${card.last4}` : null,
    funding: card?.funding || null,
    cvc: card?.checks?.cvc || null,
    postalCode: card?.checks?.postalCode || null,
    reference: details.providerPaymentId || null,
  };
}

// Who took an order's money: { provider, label, online, gateway }. `gateway` holds the payment's details for Square and PayPal;
// its amount is in the currency's smallest unit. Stripe's are read from its own stored session. Orders from before details were kept were all paid through Stripe.
export function paidWith(order) {
  if (!order?.stripeSessionId) return { provider: null, label: "", online: false, gateway: null };
  const details = order.stripePaymentDetails;
  const provider = isGateway(details?.channel) ? details.channel : "stripe";
  return { provider, label: providerInfo(provider).label, online: true, gateway: provider === "stripe" ? null : gatewayView(details) };
}
