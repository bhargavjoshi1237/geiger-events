import { NextResponse } from "next/server";

import { setRenewal } from "@/lib/memberships/checkout";
import { emailPattern } from "@/lib/portal/email_pattern";
import { getSessionMember } from "@/lib/portal/session";
import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const refuse = (error, status) => NextResponse.json({ error }, { status });

const mine = (email) =>
  adminClient()
    .from("membership_members")
    .select("id, status, expires_at, metadata, plan:ticketing_records(active, deleted_at)")
    .ilike("email", emailPattern(email))
    .is("deleted_at", null);

// Why a stopped renewal can't be started again, or "".
function restartProblem(row) {
  if (row.status !== "Active" || !row.expires_at || new Date(row.expires_at) <= new Date()) return "This membership has ended. You can join again instead.";
  if (row.metadata.renewalStoppedBy === "organiser") return "The organiser stopped this renewal, so please contact them to restart it.";
  if (!row.plan?.active || row.plan.deleted_at) return "This plan is no longer offered, so it can't be renewed.";
  return "";
}

// The signed-in member's memberships that were sold to renew by card: { memberships: { [id]: { autoRenew, renewalFailed, canRestart } } }.
export async function GET() {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const { data, error } = await mine(member.email).not("metadata->>subscriptionId", "is", null);
  if (error) return refuse("We couldn't load your memberships. Please try again.", 503);
  return NextResponse.json({
    memberships: Object.fromEntries(
      data.map((m) => [m.id, { autoRenew: m.metadata.autoRenew === true, renewalFailed: m.metadata.renewalFailed === true, canRestart: m.metadata.autoRenew !== true && !restartProblem(m) }]),
    ),
  });
}

// { membershipId, renew }: a member stops the renewal of their membership, or starts it again before it ends. The time they paid for stays theirs.
export async function POST(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const { membershipId, renew } = (await request.json().catch(() => null)) || {};
  if (!UUID_RE.test(String(membershipId || "")) || typeof renew !== "boolean") return refuse("Invalid request.", 400);

  const { data: row, error } = await mine(member.email).eq("id", membershipId).maybeSingle();
  if (error) return refuse("We couldn't load your membership. Please try again.", 503);
  const { subscriptionId, stripeAccount, autoRenew } = row?.metadata || {};
  if (!row || !subscriptionId || !stripeAccount) return refuse("This membership doesn't renew by itself.", 404);
  if (Boolean(autoRenew) === renew) return NextResponse.json({ ok: true, autoRenew: renew });
  const problem = renew ? restartProblem(row) : "";
  if (problem) return refuse(problem, 409);

  try {
    if (!(await setRenewal({ subscriptionId, stripeAccount, renew }))) return refuse("This membership has ended. You can join again instead.", 409);
  } catch (e) {
    console.error("[portal.membership.renewal]", e);
    return refuse(`We couldn't ${renew ? "restart" : "stop"} the renewal. Please try again.`, 502);
  }
  // Stripe's own event writes the same; this only saves the member from waiting for it.
  const saved = await adminClient().from("membership_members").update({ metadata: { ...row.metadata, autoRenew: renew } }).eq("id", row.id);
  if (saved.error) console.error("[portal.membership.renewal]", saved.error.message);
  return NextResponse.json({ ok: true, autoRenew: renew });
}
