import { normalizeCardRules } from "@geiger/pay";

import { adminClient } from "@/lib/supabase/admin";

const PROJECT = { table: "payment_settings", key: "project_id" };
const EVENT = { table: "event_card_rules", key: "event_id" };

function admin() {
  const sb = adminClient();
  if (!sb) throw new Error("Service-role Supabase client is not configured.");
  return sb;
}

async function read({ table, key }, id) {
  if (!id) return null;
  const { data, error } = await admin().from(table).select("card_rules").eq(key, id).maybeSingle();
  if (error) throw new Error(`Load card rules: ${error.message}`);
  return data ? normalizeCardRules(data.card_rules) : null;
}

export const projectCardRules = async (projectId) => (await read(PROJECT, projectId)) || normalizeCardRules(null);

// Null while the event follows its project.
export const eventCardRules = (eventId) => read(EVENT, eventId);

// The rules a sale runs with. Throws when they can't be read: selling without a check the organiser turned on is worse than a retry.
export async function cardRulesFor(event) {
  const [own, project] = await Promise.all([eventCardRules(event.id), projectCardRules(event.projectId)]);
  return own || project;
}

export async function saveProjectCardRules(projectId, rules, userId) {
  const { error } = await admin()
    .from(PROJECT.table)
    .upsert({ project_id: projectId, card_rules: normalizeCardRules(rules), updated_by: userId }, { onConflict: PROJECT.key });
  if (error) throw new Error(`Save card rules: ${error.message}`);
}

// Null rules put the event back on its project's.
export async function saveEventCardRules({ eventId, projectId }, rules, userId) {
  const table = admin().from(EVENT.table);
  const { error } = rules
    ? await table.upsert(
        { event_id: eventId, project_id: projectId, card_rules: normalizeCardRules(rules), updated_by: userId },
        { onConflict: EVENT.key },
      )
    : await table.delete().eq(EVENT.key, eventId);
  if (error) throw new Error(`Save card rules: ${error.message}`);
}
