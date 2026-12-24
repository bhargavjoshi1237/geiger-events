import { applySaleDefaults } from "@/lib/events/sale_defaults";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";

// Server-only: the event as it sells, with the project's ticket settings and every access code on it.
// Throws when the settings can't be read, so a sale never goes through with rules missing.
export async function getSaleEvent(eventId) {
  const client = adminClient();
  if (!client) throw new Error("Service-role Supabase client is not configured.");
  const [event, rules] = await Promise.all([getEvent(eventId, { client }), client.rpc("sale_rules", { p_event_id: eventId })]);
  if (!event) return null;
  if (rules.error) throw new Error(`Load sale rules: ${rules.error.message}`);
  return applySaleDefaults(event, rules.data || {});
}
