import { createServerClient } from "@supabase/ssr";
import { createPay } from "@geiger/pay/server";

import { getDemoStripe, getStripe } from "@/lib/stripe/server";
import { adminClient } from "@/lib/supabase/admin";

// Events sells through each organization's own accounts at Stripe, Square and PayPal; Geiger takes no cut for now.
export const pay = createPay({ app: "events" });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The signed-in user's Supabase client from request cookies, for owner and membership checks.
export async function sessionClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (items) => {
        for (const { name, value, options } of items) cookieStore.set(name, value, options);
      },
    },
  });
}

function requireAdmin() {
  const sb = adminClient();
  if (!sb) throw new Error("Service-role Supabase client is not configured.");
  return sb;
}

export async function projectOrganization(projectId) {
  if (!UUID.test(projectId ?? "")) return null;
  const { data, error } = await requireAdmin()
    .schema("public")
    .from("projects")
    .select("organization_id")
    .eq("id", projectId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Load project: ${error.message}`);
  return data?.organization_id || null;
}

// How a project takes money. Demo mode runs its ticket checkout on Geiger's Stripe sandbox instead of the connected accounts.
const viewPayments = (row) => ({
  demoMode: row?.demo_mode === true,
  cardProvider: row?.card_provider || "stripe",
  paypal: row?.paypal === true,
});
const PAYMENT_COLUMNS = { demoMode: "demo_mode", cardProvider: "card_provider", paypal: "paypal" };
const PAYMENT_SELECT = Object.values(PAYMENT_COLUMNS).join(",");

export async function projectPayments(projectId) {
  if (!UUID.test(projectId ?? "")) return viewPayments(null);
  const { data, error } = await requireAdmin().from("payment_settings").select(PAYMENT_SELECT).eq("project_id", projectId).maybeSingle();
  if (error) throw new Error(`Load payment settings: ${error.message}`);
  return viewPayments(data);
}

export const getDemoMode = async (projectId) => (await projectPayments(projectId)).demoMode;

// `changes` holds any of demoMode, cardProvider and paypal.
export async function saveProjectPayments(projectId, changes, userId) {
  const row = Object.fromEntries(Object.entries(changes).map(([key, value]) => [PAYMENT_COLUMNS[key], value]));
  const { data, error } = await requireAdmin()
    .from("payment_settings")
    .upsert({ project_id: projectId, ...row, updated_by: userId }, { onConflict: "project_id" })
    .select(PAYMENT_SELECT)
    .single();
  if (error) throw new Error(`Save payment settings: ${error.message}`);
  return viewPayments(data);
}

// A ticket checkout's channel travels back on the success URL as `pay=demo` or `pay=acct_…`; absent means a pre-Connect platform session.
export function channelParam(channel) {
  return channel.kind === "demo" ? "demo" : channel.stripeAccount;
}

export function channelFromParam(value) {
  if (value === "demo") return { kind: "demo" };
  if (/^acct_[A-Za-z0-9]+$/.test(value || "")) return { kind: "connected", stripeAccount: value };
  return { kind: "platform" };
}

export function stripeForChannel(channel = { kind: "platform" }) {
  if (channel.kind === "demo") return { stripe: getDemoStripe(), options: undefined };
  if (channel.kind === "connected") return { stripe: getStripe(), options: { stripeAccount: channel.stripeAccount } };
  return { stripe: getStripe(), options: undefined };
}

// Tickets are only issued for a session Geiger itself created for this event's project, on the account it claims.
export async function confirmChannel(session, channel, event) {
  const meta = session?.metadata || {};
  if (channel.kind === "connected") {
    const paymentId = meta.geiger_payment;
    if (!UUID.test(paymentId ?? "") || !event?.projectId) return false;
    const record = await pay.payments.get(paymentId);
    return Boolean(
      record &&
        record.app === pay.app &&
        record.checkout_session_id === session.id &&
        record.stripe_account_id === channel.stripeAccount &&
        record.project_id === event.projectId,
    );
  }
  // A demo session stops issuing tickets the moment the project leaves demo mode.
  if (channel.kind === "demo" || meta.paymentMode === "demo") return getDemoMode(event?.projectId);
  return true;
}
