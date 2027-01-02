import { cardRulesProblem } from "@geiger/pay";
import { PayError } from "@geiger/pay/server";

import { canManage, readJson, requireOwner, withProject } from "@/lib/pay/access";
import { eventCardRules, projectCardRules, saveEventCardRules, saveProjectCardRules } from "@/lib/pay/card_rules";
import { projectPayments } from "@/lib/pay/server";
import { getEvent } from "@/lib/supabase/events";
import { adminClient } from "@/lib/supabase/admin";

async function requireEvent(eventId, projectId) {
  const event = await getEvent(eventId, { client: adminClient() });
  if (event?.projectId !== projectId) throw new PayError("not_found", "This event isn't part of the project.", { status: 404 });
}

// `{ rules, eventRules, cardProvider, canManage }`: the project's card rules, the event's own when it has any, and who takes the cards.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const projectId = params.get("projectId");
  const eventId = params.get("eventId");
  return withProject(projectId, async ({ session, organizationId }) => {
    if (eventId) await requireEvent(eventId, projectId);
    const [rules, eventRules, { cardProvider }, manage] = await Promise.all([
      projectCardRules(projectId),
      eventCardRules(eventId),
      projectPayments(projectId),
      canManage(session, organizationId, projectId),
    ]);
    return { rules, eventRules, cardProvider, canManage: manage };
  });
}

// With an eventId it saves that event's own rules, and `rules: null` puts the event back on its project's.
export async function PUT(request) {
  const { projectId, eventId = null, rules = null } = await readJson(request);
  return withProject(projectId, async ({ session, user, organizationId }) => {
    await requireOwner(session, organizationId, projectId, "Only organization owners can change card rules.");
    if (!rules && !eventId) throw new PayError("invalid_request", "Missing the card rules to save.");
    const problem = rules ? cardRulesProblem(rules) : "";
    if (problem) throw new PayError("invalid_request", problem);
    if (eventId) {
      await requireEvent(eventId, projectId);
      await saveEventCardRules({ eventId, projectId }, rules, user.id);
    } else {
      await saveProjectCardRules(projectId, rules, user.id);
    }
    return { saved: true };
  }, { write: true });
}
