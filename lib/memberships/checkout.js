import { toMinorUnits } from "@geiger/pay";

import { computeTax, taxFor } from "@/lib/events/tax";
import { renewsBy } from "@/lib/memberships/periods";
import { openCheckout } from "@/lib/pay/open_checkout";
import { channelForSession, projectCurrency, saleChannel } from "@/lib/pay/server";
import { getDemoStripe, getStripe, isDemoConfigured } from "@/lib/stripe/server";
import { adminClient } from "@/lib/supabase/admin";

// Selling a membership plan: a direct charge on the organiser's connected Stripe account, in the project's currency.

const NOT_READY = "memberships can't be bought online yet";

async function projectSettings(projectId) {
  const { data, error } = await adminClient()
    .from("ticketing_settings")
    .select("module, config")
    .eq("project_id", projectId)
    .in("module", ["membership", "tax"]);
  if (error) throw new Error(`Load settings: ${error.message}`);
  return Object.fromEntries((data || []).map((row) => [row.module, row.config || {}]));
}

// What the plan costs, in minor units, as Stripe line items.
export function membershipLines(plan, { currency, tax, interval }) {
  const price = toMinorUnits(plan.price, currency);
  const taxed = computeTax(tax, { memberships: price });
  const extra = taxed.added ? taxed.lines.map((line) => ({ name: `${line.name} (${line.percent}%)`, amount: line.amount })) : [];
  const items = [{ name: `${plan.name} membership`, ...(plan.description ? { description: plan.description.slice(0, 200) } : {}), amount: price }, ...extra];
  return { items: items.filter((i) => i.amount > 0).map((i) => ({ ...i, quantity: 1, ...(interval ? { interval } : {}) })), tax: taxed.amount };
}

// `{ url }` for the buyer's Stripe page, or `{ error, status }` with the reason there isn't one.
export async function startMembershipCheckout({ plan, member, successUrl, cancelUrl }) {
  const route = await saleChannel(plan.projectId, NOT_READY);
  if (route.error) return route;
  const { channel } = route;
  const [settings, currency] = await Promise.all([
    projectSettings(plan.projectId),
    projectCurrency(plan.projectId, channel.defaultCurrency),
  ]);
  // The sandbox has no renewals to report, so demo sales are always for one period.
  const interval = channel.kind === "connected" && settings.membership?.autoRenew ? renewsBy(plan.billingPeriod) : null;
  const { items, tax } = membershipLines(plan, { currency, tax: taxFor(settings.tax), interval });
  const metadata = { kind: "membership", planId: plan.id, email: member.email, name: String(member.name || "").slice(0, 200), tax: String(tax) };

  const url = await openCheckout({
    channel,
    projectId: plan.projectId,
    reference: plan.id,
    mode: interval ? "subscription" : "payment",
    items,
    currency,
    successUrl,
    cancelUrl,
    email: member.email,
    description: `${plan.name} membership`,
    metadata,
  });
  return { url };
}

// The paid session and the account that holds it: the organiser's, the demo sandbox, or Geiger's own for sales begun before accounts were connected.
export async function findMembershipSession(sessionId) {
  const connected = await channelForSession(sessionId);
  if (connected) {
    return { channel: connected, session: await getStripe().checkout.sessions.retrieve(sessionId, {}, { stripeAccount: connected.stripeAccount }) };
  }
  const tries = [
    ...(isDemoConfigured() && sessionId.startsWith("cs_test_") ? [{ channel: { kind: "demo" }, stripe: getDemoStripe() }] : []),
    { channel: { kind: "platform" }, stripe: getStripe() },
  ];
  for (const { channel, stripe } of tries) {
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      return { session, channel: session.metadata?.paymentMode === "demo" ? { kind: "demo" } : channel };
    } catch (error) {
      if (error?.code !== "resource_missing") throw error;
    }
  }
  return null;
}

// Turns the next renewal on or off; the member keeps the time they paid for either way. False when Stripe has already ended the subscription.
export async function setRenewal({ stripeAccount, subscriptionId, renew }) {
  if (renew) {
    const { status } = await getStripe().subscriptions.retrieve(subscriptionId, {}, { stripeAccount });
    if (["canceled", "incomplete_expired"].includes(status)) return false;
  }
  await getStripe().subscriptions.update(subscriptionId, { cancel_at_period_end: !renew }, { stripeAccount });
  return true;
}

