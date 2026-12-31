import { getDemoMode, pay, projectOrganization } from "@/lib/pay/server";
import { isDemoConfigured } from "@/lib/stripe/server";

const NOT_READY = {
  error: "The organiser hasn't finished setting up payments, so tickets can't be bought online yet.",
  status: 409,
};

// Stripe keeps a session payable for 24 hours. Places kept for one buyer aren't, so their payment closes first: half an hour is
// the shortest Stripe allows.
export const HELD_SESSION_MS = 31 * 60_000;

export const statementDescriptor = (event) =>
  String(event.payments?.statementDescriptor || "").replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 22).trim();

// Demo mode charges Geiger's Stripe sandbox; otherwise the sale is a direct charge on the organization's connected account.
export async function checkoutChannel(event) {
  if (await getDemoMode(event.projectId)) {
    if (!isDemoConfigured()) return { error: "Demo checkout isn't available right now.", status: 503 };
    return { channel: { kind: "demo" } };
  }
  const organizationId = await projectOrganization(event.projectId);
  if (!organizationId || !pay.configured) return NOT_READY;
  try {
    const account = await pay.accounts.requireReady(organizationId);
    return { channel: { kind: "connected", organizationId, stripeAccount: account.stripe_account_id } };
  } catch (error) {
    if (error?.code === "account_not_connected" || error?.code === "account_not_ready") return NOT_READY;
    throw error;
  }
}
