import { NextResponse } from "next/server";

import { stopRenewal } from "@/lib/memberships/checkout";
import { emailPattern } from "@/lib/portal/email_pattern";
import { getSessionMember } from "@/lib/portal/session";
import { adminClient } from "@/lib/supabase/admin";

const refuse = (error, status) => NextResponse.json({ error }, { status });

// The signed-in member's memberships that renew by card: { memberships: { [id]: { autoRenew, renewalFailed } } }.
export async function GET() {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const { data, error } = await adminClient()
    .from("membership_members")
    .select("id, metadata")
    .ilike("email", emailPattern(member.email))
    .is("deleted_at", null)
    .not("metadata->>subscriptionId", "is", null);
  if (error) return refuse("We couldn't load your memberships. Please try again.", 503);
  return NextResponse.json({ memberships: Object.fromEntries(data.map((m) => [m.id, { autoRenew: m.metadata.autoRenew === true, renewalFailed: m.metadata.renewalFailed === true }])) });
}

// A member turns off auto-renewal; the membership runs to the end of the time they paid for.
export async function POST(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const { membershipId } = await request.json().catch(() => ({}));
  if (!membershipId) return refuse("Missing membership.", 400);

  const sb = adminClient();
  const { data: row, error } = await sb
    .from("membership_members")
    .select("id, expires_at, metadata")
    .eq("id", membershipId)
    .ilike("email", emailPattern(member.email))
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return refuse("We couldn't load your membership. Please try again.", 500);
  const { subscriptionId, stripeAccount, autoRenew } = row?.metadata || {};
  if (!row || !subscriptionId || !stripeAccount) return refuse("This membership doesn't renew by itself.", 404);

  if (autoRenew) {
    try {
      await stopRenewal({ subscriptionId, stripeAccount });
      const saved = await sb.from("membership_members").update({ metadata: { ...row.metadata, autoRenew: false } }).eq("id", row.id);
      if (saved.error) console.error("[portal.membership.cancel]", saved.error.message);
    } catch (e) {
      console.error("[portal.membership.cancel]", e);
      return refuse("We couldn't stop the renewal. Please try again.", 502);
    }
  }
  return NextResponse.json({ ok: true, expiresAt: row.expires_at });
}
