import { sendNotificationEmail } from "@/lib/email/notifications";
import { MAX_INVITES_AT_ONCE, parseGuestList } from "@/lib/events/page_access/guest_list";
import { inviteEmail } from "@/lib/events/page_access/invite_email";
import { inviteUrl } from "@/lib/events/page_access/server";
import { EVENT_FIELDS } from "@/lib/events/rsvp/server";
import { ownBaseUrl } from "@/lib/net/return_url";
import { underLimit } from "@/lib/net/public_limit";
import { UUID_RE, json, mapLimit, userClient } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const FIELDS = "id,email,name,sent_at,opened_at,revoked_at,created_at";
const view = (row) => ({ id: row.id, email: row.email, name: row.name, sentAt: row.sent_at, openedAt: row.opened_at });

async function must(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// The signed-in person's session, once their role lets them decide who sees this event; otherwise the answer to send back.
async function allowed(request, eventId, permission = "events.event.publish") {
  if (!UUID_RE.test(eventId)) return { refused: json({ error: "Event not found." }, 404) };
  if (!adminClient()) return { refused: json({ error: "Invitations aren't set up on this server." }, 503) };
  const session = await userClient(request);
  if (!session) return { refused: json({ error: "Sign in to continue." }, 401) };
  const ok = await must(session.sb.rpc("event_allows", { p_event: eventId, p_permission: permission }), "event_allows");
  return ok === true ? { session } : { refused: json({ error: "Your role can't change who sees this event." }, 403) };
}

async function guarded(label, run) {
  try {
    return await run();
  } catch (error) {
    console.error(`[event.invites.${label}]`, error);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

// Everyone invited and not withdrawn.
export async function GET(request, { params }) {
  const { eventId } = await params;
  return guarded("list", async () => {
    const { session, refused } = await allowed(request, eventId, "events.event.edit");
    if (refused) return refused;
    const rows = await must(session.sb.from("event_invites").select(FIELDS).eq("event_id", eventId).is("revoked_at", null).order("created_at", { ascending: false }).limit(1000), "list");
    return json({ invites: rows.map(view) });
  });
}

// { guests, message } adds and emails people; { resend: id } emails one again.
export async function POST(request, { params }) {
  const { eventId } = await params;
  const body = await request.json().catch(() => ({}));
  return guarded("send", async () => {
    const { session, refused } = await allowed(request, eventId);
    if (refused) return refused;
    const db = adminClient();
    const event = await must(db.from("events").select(EVENT_FIELDS).eq("id", eventId).is("deleted_at", null).maybeSingle(), "event");
    if (!event) return json({ error: "Event not found." }, 404);
    if ((event.status || "Draft") === "Draft") return json({ error: "Publish the event first, so the invitation link opens." }, 409);
    if (!(await underLimit(db, `event-invites:${event.project_id}`, 60, 3600))) return json({ error: "That's a lot of invitations. Try again in an hour." }, 429);

    let rows;
    if (body.resend) {
      if (!UUID_RE.test(String(body.resend))) return json({ error: "Invalid request." }, 400);
      rows = await must(db.from("event_invites").select(FIELDS).eq("event_id", eventId).eq("id", body.resend).is("revoked_at", null), "resend");
      if (!rows.length) return json({ error: "That invitation was withdrawn." }, 404);
    } else {
      const { people } = parseGuestList(String(body.guests || "").slice(0, 60_000));
      if (!people.length) return json({ error: "Add at least one email address." }, 400);
      if (people.length > MAX_INVITES_AT_ONCE) return json({ error: `Invite up to ${MAX_INVITES_AT_ONCE} people at a time.` }, 400);
      const known = await must(db.from("event_invites").select(FIELDS).eq("event_id", eventId).in("email", people.map((p) => p.email)), "known");
      const byEmail = new Map(known.map((row) => [row.email, row]));
      const fresh = people.filter((p) => !byEmail.has(p.email)).map((p) => ({ ...p, project_id: event.project_id, event_id: eventId, invited_by: session.user.id }));
      const back = known.filter((row) => row.revoked_at).map((row) => row.id);
      const added = fresh.length ? await must(db.from("event_invites").insert(fresh).select(FIELDS), "add") : [];
      const restored = back.length ? await must(db.from("event_invites").update({ revoked_at: null, sent_at: null, opened_at: null }).in("id", back).select(FIELDS), "restore") : [];
      rows = [...added, ...restored, ...known.filter((row) => !row.revoked_at && !row.sent_at)];
      if (!rows.length) return json({ error: "Everyone on that list is already invited." }, 409);
    }

    const baseUrl = ownBaseUrl(request);
    const from = event.organizer || session.user.user_metadata?.full_name || "";
    const message = String(body.message || "").trim().slice(0, 1000);
    const now = new Date().toISOString();
    const invites = await mapLimit(rows, 5, async (row) => {
      const mail = inviteEmail({ event, name: row.name, message, from, url: inviteUrl(baseUrl, eventId, row.id) });
      const sent = await sendNotificationEmail({ projectId: event.project_id, template: "events.event_invite", to: row.email, ...mail, idempotencyKey: `event-invite:${row.id}:${row.sent_at || "first"}` });
      if (!sent.ok) return { ...view(row), failed: true };
      const { error } = await db.from("event_invites").update({ sent_at: now }).eq("id", row.id);
      if (error) console.error("[event.invites.record]", error.message);
      return { ...view(row), sentAt: now };
    });
    return json({ invites, failed: invites.filter((i) => i.failed).length });
  });
}

// { id } withdraws an invitation; the link and any visit it opened stop working at once.
export async function DELETE(request, { params }) {
  const { eventId } = await params;
  const { id } = await request.json().catch(() => ({}));
  return guarded("withdraw", async () => {
    const { refused } = await allowed(request, eventId);
    if (refused) return refused;
    if (!UUID_RE.test(String(id || ""))) return json({ error: "Invalid request." }, 400);
    await must(adminClient().from("event_invites").update({ revoked_at: new Date().toISOString() }).eq("event_id", eventId).eq("id", id), "withdraw");
    return json({ ok: true });
  });
}
