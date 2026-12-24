import { memberBenefits } from "@/lib/memberships/benefits";
import { activeMemberships } from "@/lib/portal/memberships";
import { getSessionMember } from "@/lib/portal/session";
import { adminClient } from "@/lib/supabase/admin";

// How many orders at this event already used each plan's offer.
async function usesOf(eventId, memberId) {
  const { data, error } = await adminClient()
    .from("event_orders")
    .select("plan:metadata->member->>id")
    .eq("event_id", eventId)
    .eq("metadata->member->>portalId", memberId)
    .is("cancelled_at", null)
    .limit(200);
  if (error) throw new Error(`Load member orders: ${error.message}`);
  const uses = {};
  for (const row of data) uses[row.plan] = (uses[row.plan] || 0) + 1;
  return uses;
}

// What the signed-in portal member gets at this event, or null. A typed email never counts: only the member's own session does.
export async function memberAtCheckout(event) {
  const member = await getSessionMember();
  if (!member?.email || !event?.projectId) return null;
  const memberships = await activeMemberships(member.email, event.projectId);
  if (!memberships.length) return null;
  const benefits = memberBenefits(event, memberships, { uses: await usesOf(event.id, String(member.id)) });
  return benefits ? { ...benefits, portalId: String(member.id) } : null;
}
