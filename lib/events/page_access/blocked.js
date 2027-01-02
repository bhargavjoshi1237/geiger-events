import { emailPattern } from "@/lib/portal/email_pattern";
import { adminClient } from "@/lib/supabase/admin";

// Whether the organizer blocked one of these addresses. Asked in parts, so a big group order still fits in a request.
export async function anyBlocked(projectId, emails) {
  const list = [...new Set(emails.filter((e) => typeof e === "string").map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (let i = 0; i < list.length; i += 40) {
    const match = list.slice(i, i + 40).map((e) => `email.ilike.${JSON.stringify(emailPattern(e))}`).join(",");
    const { data, error } = await adminClient().from("contacts").select("id").eq("project_id", projectId).eq("blocked", true).is("deleted_at", null).or(match).limit(1);
    if (error) throw new Error(`blocked contacts: ${error.message}`);
    if (data.length) return true;
  }
  return false;
}
