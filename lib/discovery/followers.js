import { loadOptouts } from "@/lib/campaigns/audience";
import { loadSenders } from "@/lib/messaging/context";
import { cleanEmail, personFromFollower, pickRecipients } from "@/lib/messaging/people";
import { selectAll } from "@/lib/supabase/select_all";

const CHUNK = 500;
// Publishing by mistake happens, so there is a little time to take it back.
const HOLD_MS = 10 * 60_000;

export const CONTENT = { subject: "New event: {{event_name}}", previewText: "{{event_date}}", greeting: true, body: "", blocks: [{ id: "intro", type: "text", text: "{{organizer}} just announced a new event." }, { id: "event", type: "event" }] };

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// Queues one email per follower when a public event is published. The key per event and address means nobody hears twice.
export async function tellFollowers(sb, item, event, { now = new Date() } = {}) {
  if (item.type !== "event.published" || !event || event.deleted_at || event.visibility !== "Public" || ["Draft", "Ended", "Cancelled"].includes(event.status)) return 0;
  // The other dates of a repeating event were announced with the first one.
  if (event.metadata?.occurrence?.sourceId) return 0;
  // Following a project isn't a request to hear about its past.
  if (event.event_date && event.event_date < now.toISOString().slice(0, 10)) return 0;
  const profile = await rows(sb.from("organiser_profile").select("email_followers").eq("project_id", item.project_id).is("deleted_at", null).maybeSingle(), "profile");
  if (profile?.email_followers === false) return 0;
  const sender = (await loadSenders(sb, [item.project_id])).get(item.project_id);
  if (!sender?.footerAddress) return 0;
  const [followers, blocked, optouts] = await Promise.all([
    selectAll(() => sb.from("organiser_followers").select("id,email,name").eq("project_id", item.project_id).order("id")),
    selectAll(() => sb.from("contacts").select("id,email").eq("project_id", item.project_id).eq("blocked", true).is("deleted_at", null).order("id")),
    loadOptouts(sb, item.project_id, "email"),
  ]);
  if (followers.error || blocked.error) throw new Error((followers.error || blocked.error).message);
  const barred = new Set(blocked.data.map((c) => cleanEmail(c.email)));
  const picked = pickRecipients(followers.data.map(personFromFollower).map((p) => ({ ...p, blocked: barred.has(cleanEmail(p.email)) })), { channel: "email", optouts });
  const list = picked.filter((p) => p.address).map(({ person, address, skip }) => ({
    project_id: item.project_id, event_id: event.id, source: "follow", source_id: event.id, channel: "email", name: person.name, address, content: CONTENT,
    dedupe_key: `follow:${event.id}:${address}`, status: skip ? "skipped" : "queued", reason: skip || null, send_after: new Date(now.getTime() + HOLD_MS).toISOString(),
  }));
  for (let i = 0; i < list.length; i += CHUNK) await rows(sb.from("message_sends").upsert(list.slice(i, i + CHUNK), { onConflict: "dedupe_key", ignoreDuplicates: true }), "queue");
  return list.length;
}
