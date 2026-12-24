import { sendNotificationEmail } from "@/lib/email/notifications";
import { settleGuestEmail } from "@/lib/guest_emails/runner";
import { emailPattern } from "@/lib/portal/email_pattern";
import { adminClient } from "@/lib/supabase/admin";

import { rsvpEmail } from "./email.js";
import { answersByQuestion } from "./rules.js";
import { rsvpToken, rsvpUrl } from "./token.js";

const NOTICE = { Confirmed: "registration_confirmed", Pending: "registration_pending", Waitlisted: "waitlist_joined", offer: "waitlist_promoted" };
// The switch in Settings → Notifications that covers a message.
export const rsvpNotice = (kind) => NOTICE[kind] || "registration_confirmed";
export const REGISTRATION_FIELDS = "id,event_id,project_id,name,email,phone,status,source,party_size,plus_ones,answers,dietary,accessibility,waitlist_position,claim_expires_at,metadata,deleted_at";
export const EVENT_FIELDS = "id,project_id,name,status,type,event_date,event_time,timezone,venue,address,city,organizer,cover_url,metadata";

async function one(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

export const loadRegistration = (id) => one(adminClient().from("registrations").select(REGISTRATION_FIELDS).eq("id", id).is("deleted_at", null).maybeSingle(), "registration");
export const loadEventRow = (id) => one(adminClient().from("events").select(EVENT_FIELDS).eq("id", id).is("deleted_at", null).maybeSingle(), "event");

// A signed-in guest's own answer to this event, and what they told this organizer last time, by question wording.
export async function knownGuest(eventId, projectId, emails, name = "") {
  const sb = adminClient();
  const filter = emails.map((email) => `email.ilike.${JSON.stringify(emailPattern(email))}`).join(",");
  const mine = (query) => one(query.or(filter).is("deleted_at", null).order("created_at", { ascending: false }).limit(1), "known guest");
  const [here, before, event] = await Promise.all([
    mine(sb.from("registrations").select("id,email,status").eq("event_id", eventId).in("status", ["Confirmed", "Checked-in", "Pending", "Waitlisted", "Maybe"])),
    mine(sb.from("registrations").select("name,answers,dietary,accessibility").eq("project_id", projectId)),
    one(sb.rpc("unlocked_event", { p_event_id: eventId }), "event"),
  ]);
  const last = before[0];
  const answers = last && event?.metadata?.registrationForm?.autofill !== false
    ? answersByQuestion(event.metadata, { answers: last.answers, dietary: last.dietary || "", accessibility: last.accessibility || "" })
    : {};
  return {
    registration: here[0] ? { token: rsvpToken(here[0].id), email: here[0].email, status: here[0].status } : null,
    prefill: { name: last?.name || name || "", email: emails[0], answers },
  };
}

// Emails one guest about their answer, with their own link. Returns the send result; { ok: false, skipped: true } when it's switched off.
export async function sendRsvpEmail(kind, { event, registration, baseUrl, sells = false }) {
  if (!registration?.email) return { ok: false, skipped: true };
  const rsvp = event.metadata?.rsvp || {};
  if (kind === "Confirmed" && rsvp.sendConfirmation === false) return { ok: false, skipped: true };
  const message = rsvpEmail(kind, {
    event, name: registration.name, party: registration.party_size, position: registration.waitlist_position, expiresAt: registration.claim_expires_at,
    url: rsvpUrl(baseUrl, event.id, registration.id), sells, canChange: rsvp.allowChanges !== false,
    qrUrl: kind === "Confirmed" && event.type !== "Online" && registration.metadata?.attending !== "online" ? `${baseUrl}/api/checkout/registration/${registration.id}/qr` : "",
  });
  const answered = registration.metadata?.respondedAt || "";
  const result = await sendNotificationEmail({
    projectId: event.project_id,
    // A link the guest asked for is always sent.
    notification: kind === "link" ? null : rsvpNotice(kind),
    template: `events.${rsvpNotice(kind)}`,
    to: registration.email,
    ...message,
    idempotencyKey: kind === "link" ? undefined : `rsvp:${registration.id}:${kind}:${registration.claim_expires_at || answered}`,
  });
  // The database queued the same news in case this one never went out.
  if (result.ok && NOTICE[kind] && kind !== "offer") await settleGuestEmail(`registration:${registration.id}:${kind}`);
  return result;
}
