import { adminClient } from "@/lib/supabase/admin";
import { emailPattern } from "@/lib/portal/email_pattern";
import { includedSummary } from "@/lib/memberships/entitlements";
import { extendedExpiry, planExpiry, RENEW_WINDOW_DAYS } from "@/lib/memberships/periods";
import { projectCurrency } from "@/lib/pay/server";

function planConfig(row) {
  const c = row?.config && typeof row.config === "object" ? row.config : {};
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    name: row.name ?? "Membership",
    price: Number(c.price ?? 0),
    billingPeriod: c.billingPeriod ?? "yearly",
    discountPercent: Number(c.discountPercent ?? 0),
    benefits: Array.isArray(c.benefits) ? c.benefits : [],
    included: includedSummary(c),
    description: c.description ?? "",
    posterUrl: c.posterUrl ?? "",
  };
}

const DAY = 86_400_000;

export async function listMemberProjectIds(email) {
  const sb = adminClient();
  if (!sb || !email) return [];
  const ids = new Set();
  const [orders, members] = await Promise.all([
    sb.from("event_orders").select("project_id").ilike("buyer_email", emailPattern(email)),
    sb
      .from("membership_members")
      .select("project_id")
      .ilike("email", emailPattern(email))
      .is("deleted_at", null),
  ]);
  for (const r of orders.data || []) if (r.project_id) ids.add(r.project_id);
  for (const r of members.data || []) if (r.project_id) ids.add(r.project_id);
  return [...ids];
}

export async function listBuyableMembershipPlans(email) {
  const sb = adminClient();
  if (!sb || !email) return [];
  const projectIds = await listMemberProjectIds(email);
  if (!projectIds.length) return [];

  const { data: settings } = await sb
    .from("ticketing_settings")
    .select("project_id, config")
    .eq("module", "membership")
    .in("project_id", projectIds);
  const openProjects = (settings || [])
    .filter((s) => s.config?.enabled && s.config?.publicJoin)
    .map((s) => s.project_id);
  if (!openProjects.length) return [];

  const { data: plans, error } = await sb
    .from("ticketing_records")
    .select("id, project_id, name, config")
    .eq("module", "membership")
    .eq("active", true)
    .is("deleted_at", null)
    .in("project_id", openProjects);
  if (error) {
    console.error("[portal.plans]", error.message);
    return [];
  }

  const { data: held } = await sb
    .from("membership_members")
    .select("membership_id, expires_at, metadata")
    .ilike("email", emailPattern(email))
    .eq("status", "Active")
    .is("deleted_at", null);
  const currencies = new Map(
    await Promise.all([...new Set((plans || []).map((p) => p.project_id))].map(async (id) => [id, await projectCurrency(id)])),
  );
  return (plans || []).map((p) => ({
    ...planConfig(p),
    currency: currencies.get(p.project_id),
    ...holding((held || []).filter((h) => h.membership_id === p.id)),
  }));
}

// Whether these rows of one plan still run, and whether the member may already buy the next period.
function holding(rows, now = Date.now()) {
  const running = rows.filter((r) => !r.expires_at || new Date(r.expires_at).getTime() > now);
  if (!running.length) return { held: false, renewable: false, expiresAt: null };
  const last = running.reduce((a, b) => (!a.expires_at || (b.expires_at && new Date(a.expires_at) >= new Date(b.expires_at)) ? a : b));
  const renewable = Boolean(last.expires_at) && !last.metadata?.autoRenew && new Date(last.expires_at).getTime() - now <= RENEW_WINDOW_DAYS * DAY;
  return { held: !renewable, renewable, expiresAt: last.expires_at };
}

export async function getPlanForPurchase(planId) {
  const sb = adminClient();
  if (!sb || !planId) return { plan: null, buyable: false };
  const { data: row } = await sb
    .from("ticketing_records")
    .select("id, project_id, name, config, active, deleted_at")
    .eq("id", planId)
    .eq("module", "membership")
    .maybeSingle();
  if (!row || !row.active || row.deleted_at) return { plan: null, buyable: false };

  const { data: setting } = await sb
    .from("ticketing_settings")
    .select("config")
    .eq("module", "membership")
    .eq("project_id", row.project_id)
    .maybeSingle();
  const buyable = Boolean(setting?.config?.enabled && setting?.config?.publicJoin);
  return { plan: planConfig(row), buyable };
}

// `held` when the member can't buy this plan now; `expiresAt` is where a renewal starts from.
export async function membershipState(email, planId) {
  const sb = adminClient();
  if (!sb || !email || !planId) throw new Error("Couldn't read memberships.");
  const { data, error } = await sb
    .from("membership_members")
    .select("expires_at, metadata")
    .ilike("email", emailPattern(email))
    .eq("membership_id", planId)
    .eq("status", "Active")
    .is("deleted_at", null);
  if (error) throw new Error(`Load memberships: ${error.message}`);
  return holding(data || []);
}

// The plan a paid session was for. It may have been switched off since; the buyer still gets what they paid for.
async function planById(planId) {
  const { data, error } = await adminClient()
    .from("ticketing_records")
    .select("id, project_id, name, config")
    .eq("id", planId)
    .eq("module", "membership")
    .maybeSingle();
  if (error) throw new Error(`Load plan: ${error.message}`);
  return data ? planConfig(data) : null;
}

const idOf = (value) => (typeof value === "string" ? value : value?.id || null);

// Enrols the buyer of a paid membership session; the portal's return page and the Stripe webhooks all call it.
// `confirm(session, channel, { projectId })` answers whether Geiger opened this session, for this project, on this account.
export async function enrollFromSession(session, { channel, confirm }) {
  const meta = session?.metadata || {};
  if (meta.kind !== "membership" || session.payment_status !== "paid") return null;
  const plan = await planById(meta.planId);
  if (!plan) return null;
  if (!(await confirm(session, channel, { projectId: plan.projectId }))) {
    console.warn(`[portal.enroll] session ${session.id} refused on the ${channel.kind} channel`);
    return null;
  }
  return enrollMembership({
    email: String(meta.email || "").toLowerCase(),
    name: meta.name || "",
    plan,
    payment: {
      stripeSessionId: session.id,
      channel: channel.kind,
      stripeAccount: channel.stripeAccount || null,
      paymentIntentId: idOf(session.payment_intent),
      subscriptionId: idOf(session.subscription),
      autoRenew: session.mode === "subscription",
      amount: session.amount_total ?? null,
      currency: session.currency || null,
      tax: Number(meta.tax) || 0,
    },
  });
}

export async function enrollMembership({ email, name, plan, payment = null }) {
  const sb = adminClient();
  if (!sb || !email || !plan?.id) return null;
  const stripeSessionId = payment?.stripeSessionId || null;

  if (stripeSessionId) {
    const { data: existing } = await sb
      .from("membership_members")
      .select("id")
      .eq("metadata->>stripeSessionId", stripeSessionId)
      .limit(1);
    if (existing?.length) return { name: plan.name, already: true };
  }

  // Buying the next period early starts it when the current one ends, so no paid days are lost.
  const { expiresAt } = await membershipState(email, plan.id);
  const now = new Date();
  const from = expiresAt && new Date(expiresAt) > now ? new Date(expiresAt) : now;
  const { error } = await sb.from("membership_members").insert({
    project_id: plan.projectId,
    membership_id: plan.id,
    name: name || "",
    email,
    status: "Active",
    started_at: from.toISOString(),
    expires_at: planExpiry(plan.billingPeriod, from),
    metadata: { source: "portal", price: plan.price, billingPeriod: plan.billingPeriod, ...(payment || {}) },
  });
  if (error) {
    // The webhook and the return page raced; the other one enrolled this session.
    if (stripeSessionId && error.code === "23505") return { name: plan.name, already: true };
    console.error("[portal.enroll]", error.message);
    return null;
  }
  return { name: plan.name };
}

async function membersOfSubscription(subscriptionId, stripeAccount) {
  const { data, error } = await adminClient()
    .from("membership_members")
    .select("id, expires_at, metadata")
    .eq("metadata->>subscriptionId", subscriptionId)
    .eq("metadata->>stripeAccount", stripeAccount)
    .is("deleted_at", null);
  if (error) throw new Error(`Load subscription member: ${error.message}`);
  return data || [];
}

async function patchMember(member, patch, meta = {}) {
  const { error } = await adminClient()
    .from("membership_members")
    .update({ ...patch, metadata: { ...(member.metadata || {}), ...meta } })
    .eq("id", member.id);
  if (error) throw new Error(`Update member: ${error.message}`);
}

const subscriptionOf = (invoice) => idOf(invoice.parent?.subscription_details?.subscription) || idOf(invoice.subscription);

// Renewals of an auto-renewing membership, from the connected account's own Stripe events. Safe to receive twice and out of order.
export async function syncSubscription(event, stripeAccount) {
  const object = event.data.object;
  const isInvoice = event.type.startsWith("invoice.");
  const subscriptionId = isInvoice ? subscriptionOf(object) : object.id;
  if (!subscriptionId || !stripeAccount) return 0;
  const members = await membersOfSubscription(subscriptionId, stripeAccount);
  for (const member of members) {
    if (event.type === "invoice.paid") {
      const paidUntil = Math.max(0, ...(object.lines?.data || []).map((line) => line.period?.end || 0));
      const expiresAt = extendedExpiry(member.expires_at, paidUntil);
      await patchMember(member, { status: "Active", ...(expiresAt ? { expires_at: expiresAt } : {}) }, { renewalFailed: false });
    } else if (event.type === "invoice.payment_failed") {
      await patchMember(member, {}, { renewalFailed: true });
    } else if (event.type === "customer.subscription.updated") {
      await patchMember(member, {}, { autoRenew: !object.cancel_at_period_end && !object.cancel_at && !["canceled", "incomplete_expired"].includes(object.status) });
    } else if (event.type === "customer.subscription.deleted") {
      await patchMember(member, {}, { autoRenew: false });
    }
  }
  return members.length;
}

// Memberships whose time is up. Reads already ignore them; this keeps the roster honest.
export async function expireMemberships() {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  // An auto-renewing one gets three days, as Stripe takes a while to collect and report the next payment.
  const [plain, renewing] = await Promise.all([
    sb.from("membership_members").update({ status: "Expired" }).eq("status", "Active").is("deleted_at", null)
      .lt("expires_at", new Date().toISOString()).or("metadata->>autoRenew.is.null,metadata->>autoRenew.neq.true").select("id"),
    sb.from("membership_members").update({ status: "Expired" }).eq("status", "Active").is("deleted_at", null)
      .lt("expires_at", new Date(Date.now() - 3 * DAY).toISOString()).eq("metadata->>autoRenew", "true").select("id"),
  ]);
  const error = plain.error || renewing.error;
  if (error) return { ok: false, error: error.message };
  return { ok: true, expired: plain.data.length + renewing.data.length };
}

// The member's current plans in one project, as memberBenefits() reads them.
export async function activeMemberships(email, projectId) {
  const sb = adminClient();
  if (!sb || !email || !projectId) return [];
  const { data, error } = await sb
    .from("membership_members")
    .select("status, started_at, expires_at, plan:ticketing_records(id, name, config)")
    .eq("project_id", projectId)
    .ilike("email", emailPattern(email))
    .eq("status", "Active")
    .is("deleted_at", null);
  if (error) throw new Error(`Load memberships: ${error.message}`);
  return (data || []).map((m) => ({ status: m.status, startedAt: m.started_at, expiresAt: m.expires_at, plan: m.plan }));
}
