import { listGuests, normalizeContact } from "@/lib/supabase/contacts";
import { selectAll } from "@/lib/supabase/select_all";
import { isSegmentMember, listSegments } from "@/lib/supabase/segments";

import { cleanEmail, guestsOfEvent, personFromContact, personFromFollower, pickRecipients } from "../messaging/people.js";

async function all(build, label) {
  const { data, error } = await selectAll(build);
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

async function guestsOf(sb, projectId) {
  const guests = await listGuests(projectId, { client: sb });
  // A failed read must never look like an empty list.
  if (!guests) throw new Error("Couldn't load the guest list.");
  return guests;
}

const contactsOf = async (sb, projectId) =>
  (await all(() => sb.from("contacts").select("*").eq("project_id", projectId).is("deleted_at", null).order("id"), "contacts")).map(normalizeContact);

// address -> why it must not be written to.
export async function loadOptouts(sb, projectId, channel) {
  const rows = await all(() => sb.from("message_optouts").select("id,address,reason").eq("project_id", projectId).eq("channel", channel).order("id"), "opt-outs");
  return new Map(rows.map((r) => [r.address, r.reason]));
}

async function peopleFor(sb, projectId, { audience, segmentId, eventId }) {
  const source = audience?.source || "contacts";
  if (source === "event") {
    const target = audience.eventId || eventId;
    if (!target) return [];
    return guestsOfEvent(await guestsOf(sb, projectId), target, audience.guests);
  }
  const contacts = await contactsOf(sb, projectId);
  if (source === "followers") {
    const blocked = new Set(contacts.filter((c) => c.blocked).map((c) => cleanEmail(c.email)));
    const followers = await all(() => sb.from("organiser_followers").select("id,email,name").eq("project_id", projectId).order("id"), "followers");
    return followers.map(personFromFollower).map((p) => ({ ...p, blocked: blocked.has(cleanEmail(p.email)) }));
  }
  if (!segmentId) return contacts.map(personFromContact);
  const [segments, guests] = await Promise.all([listSegments(projectId, { client: sb }), guestsOf(sb, projectId)]);
  if (!segments) throw new Error("Couldn't load the segments.");
  const segment = segments.find((s) => s.id === segmentId);
  if (!segment) return [];
  const ctx = { attendingEmails: new Set(), eventsByEmail: new Map() };
  for (const g of guests) {
    const key = String(g.email || "").toLowerCase();
    ctx.attendingEmails.add(key);
    ctx.eventsByEmail.set(key, g.eventIds || []);
  }
  return contacts.filter((c) => isSegmentMember(segment, c, ctx)).map(personFromContact);
}

// Everyone a campaign is about, each with where to write to or why not. `campaign` uses the browser's field names.
export async function resolveAudience(sb, campaign, { countryCode = "" } = {}) {
  const { projectId, channel, type, audience = {}, segmentId = null, eventId = null } = campaign;
  const [people, optouts, going] = await Promise.all([
    peopleFor(sb, projectId, { audience, segmentId, eventId }),
    loadOptouts(sb, projectId, channel),
    type === "invite" && eventId ? guestsOf(sb, projectId).then((g) => new Set(guestsOfEvent(g, eventId, "everyone").map((p) => cleanEmail(p.email)))) : new Set(),
  ]);
  // Guests of an event are written to about that event, so the marketing yes is only asked of contacts unless chosen otherwise.
  const consentOnly = audience.consentOnly ?? (audience.source || "contacts") === "contacts";
  return pickRecipients(people, { channel, consentOnly, optouts, alreadyGoing: going, countryCode });
}
