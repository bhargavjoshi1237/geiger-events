import { pay, projectOrganization, projectPayments } from "@/lib/pay/server";
import { isDemoConfigured } from "@/lib/stripe/server";

const NOT_READY = {
  error: "The organiser hasn't finished setting up payments, so tickets can't be bought online yet.",
  status: 409,
};
const NOT_SELLING = new Set(["account_not_connected", "account_not_ready", "token_missing", "provider_unconfigured"]);

// Stripe keeps a session payable for 24 hours. Places kept for one buyer aren't, so their payment closes first: half an hour is
// the shortest Stripe allows.
export const HELD_SESSION_MS = 31 * 60_000;

export const statementDescriptor = (event) =>
  String(event.payments?.statementDescriptor || "").replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 22).trim();

// The organization's account with one provider, as a channel, or null while it can't take money.
async function sellerOf(provider, organizationId) {
  const service = provider === "stripe" ? pay : pay.gateway(provider);
  if (!service.configured) return null;
  try {
    const account = await service.accounts.requireReady(organizationId);
    return provider === "stripe"
      ? { kind: "connected", organizationId, stripeAccount: account.stripe_account_id }
      : { kind: "gateway", organizationId, provider };
  } catch (error) {
    if (NOT_SELLING.has(error?.code)) return null;
    throw error;
  }
}

// What the accounts behind a sale can do. Only Stripe can charge the same card again later, and a Square location takes one currency.
export const accountAbilities = ({ channel, also = null }) => ({
  plans: channel.kind !== "gateway",
  currencies: channel.provider !== "square" || Boolean(also),
});

// Who takes the money for this event: { channel, also }, or { error, status }. `also` is PayPal beside the project's cards.
// Demo mode charges Geiger's Stripe sandbox; otherwise the sale goes straight to the organization's own account.
export async function checkoutChannel(event) {
  const settings = await projectPayments(event.projectId);
  if (settings.demoMode) {
    if (!isDemoConfigured()) return { error: "Demo checkout isn't available right now.", status: 503 };
    return { channel: { kind: "demo" }, also: null };
  }
  const organizationId = await projectOrganization(event.projectId);
  if (!organizationId) return NOT_READY;
  const cards = await sellerOf(settings.cardProvider, organizationId);
  const paypal = settings.paypal
    ? await sellerOf("paypal", organizationId).catch((error) => {
        if (!cards) throw error;
        console.error("[checkout.channel] paypal", error?.message);
        return null;
      })
    : null;
  if (!cards && !paypal) return NOT_READY;
  return { channel: cards || paypal, also: cards ? paypal : null };
}
