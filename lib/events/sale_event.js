import { applySaleDefaults } from "@/lib/events/sale_defaults";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The published form attached to an event, with the code a buyer needs ("" when it doesn't ask for one).
async function attachedForm(client, event) {
  if (!UUID.test(event.formId || "")) return null;
  const { data, error } = await client
    .from("registration_forms")
    .select("id, settings")
    .eq("id", event.formId)
    .eq("project_id", event.projectId)
    .eq("status", "Published")
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Load registration form: ${error.message}`);
  const settings = data?.settings || {};
  return data ? { id: data.id, code: [true, "true"].includes(settings.codeRequired) ? String(settings.code || "").trim() : "" } : null;
}

// Server-only: the event as it sells, with the project's ticket settings, its form's questions and every access code on it.
// Throws when the settings can't be read, so a sale never goes through with rules missing.
export async function getSaleEvent(eventId) {
  const client = adminClient();
  if (!client) throw new Error("Service-role Supabase client is not configured.");
  const [event, rules, questions] = await Promise.all([
    getEvent(eventId, { client }),
    client.rpc("sale_rules", { p_event_id: eventId }),
    client.rpc("registration_questions", { p_event_id: eventId }),
  ]);
  if (!event) return null;
  if (rules.error) throw new Error(`Load sale rules: ${rules.error.message}`);
  if (questions.error) throw new Error(`Load registration questions: ${questions.error.message}`);
  return { ...applySaleDefaults(event, rules.data || {}), questions: questions.data || [], registrationForm: await attachedForm(client, event) };
}
