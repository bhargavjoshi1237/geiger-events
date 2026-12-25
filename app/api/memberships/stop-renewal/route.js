import { setRenewal } from "@/lib/memberships/checkout";
import { staffAction } from "@/lib/orders/staff";
import { adminClient } from "@/lib/supabase/admin";

// POST { id }: staff stop a member's automatic renewal at Stripe. The membership runs to the end of the paid time.
export function POST(request) {
  return staffAction(request, { table: "membership_members", columns: "id, project_id", label: "memberships.stop" }, async ({ row }) => {
    const sb = adminClient();
    const { data, error } = await sb.from("membership_members").select("metadata").eq("id", row.id).single();
    if (error) throw new Error(error.message);
    const { subscriptionId, stripeAccount, autoRenew } = data.metadata || {};
    if (!subscriptionId || !stripeAccount) return { error: "This membership doesn't renew by itself.", status: 409 };
    if (autoRenew) await setRenewal({ subscriptionId, stripeAccount, renew: false });
    // Remembered, so the member can't switch it back on themselves.
    const saved = await sb.from("membership_members").update({ metadata: { ...data.metadata, autoRenew: false, renewalStoppedBy: "organiser" } }).eq("id", row.id);
    if (saved.error) throw new Error(saved.error.message);
    return { autoRenew: false };
  });
}
