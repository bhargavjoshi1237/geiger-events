import { adminClient } from "@/lib/supabase/admin";

// Starts the "Payment failed" workflows. A failed payment leaves no order for the database to notice, so the Stripe webhook calls this. Never throws.
export async function emitPaymentFailed(session) {
  const { eventId, name, fullName, email } = session?.metadata || {};
  const sb = adminClient();
  if (!sb || !eventId || !session.id) return;
  try {
    const { data: event, error } = await sb.from("events").select("project_id").eq("id", eventId).maybeSingle();
    if (error || !event) throw new Error(error?.message || "unknown event");
    const { error: failed } = await sb.rpc("automation_emit", {
      p_project: event.project_id, p_type: "payment.failed", p_event: eventId, p_key: `payment_failed:${session.id}`,
      p_data: { name: name || fullName || session.customer_details?.name || "", email: email || session.customer_details?.email || "" },
    });
    if (failed) throw new Error(failed.message);
  } catch (e) {
    console.error("[workflows.payment_failed]", e.message);
  }
}
