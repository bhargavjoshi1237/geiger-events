import { isNotificationEnabled } from "@/lib/email/notifications";
import { EVENT_FIELDS, REGISTRATION_FIELDS, sendRsvpEmail } from "@/lib/events/rsvp/server";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { adminClient } from "@/lib/supabase/admin";

import { planOffers } from "./waitlist_rules.js";

async function must(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// Offers nobody has been emailed about yet, including ones a cut-off run left behind.
async function emailOffers(sb, { baseUrl, until }) {
  const rows = await must(
    sb.from("registrations").select(REGISTRATION_FIELDS).eq("status", "Waitlisted").is("deleted_at", null).gt("claim_expires_at", new Date().toISOString())
      .is("metadata->>offerEmailedAt", null).order("promoted_at").limit(100),
    "offers",
  );
  if (!rows.length) return 0;
  const events = await must(sb.from("events").select(EVENT_FIELDS).in("id", [...new Set(rows.map((r) => r.event_id))]), "offer events");
  const byId = new Map(events.map((e) => [e.id, e]));
  let sent = 0;
  for (const registration of rows) {
    if (Date.now() > until) break;
    const event = byId.get(registration.event_id);
    if (!event) continue;
    const sells = Boolean(event.metadata?.tickets?.length || event.metadata?.bundles?.length);
    const result = await sendRsvpEmail("offer", { event, registration, baseUrl, sells });
    if (!result.ok) continue;
    sent += 1;
    await must(sb.from("registrations").update({ metadata: { ...registration.metadata, offerEmailedAt: new Date().toISOString() } }).eq("id", registration.id).eq("status", "Waitlisted"), "offer record");
  }
  return sent;
}

// For guests who joined the line without picking a ticket; lib/waitlist/serve.js looks after everyone else and runs this after them.
// Passes on places nobody claimed, offers free ones to the next in line and emails them. Safe to run twice: each offer is made once, under the event's lock.
export async function runWaitlist({ now = new Date(), budgetMs = 40_000, request = null } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs;
  const expired = await must(sb.rpc("expire_waitlist_offers"), "expire_waitlist_offers");
  const due = await must(sb.rpc("rsvp_waitlist_due", { p_limit: 200 }), "rsvp_waitlist_due");
  const counts = { expired, offered: 0, confirmed: 0 };
  for (const item of due) {
    if (Date.now() > until) break;
    // With the offer email switched off nobody could claim, so places are given outright. So are approved places on events that sell tickets.
    const hold = !(item.sells && item.approval) && (await isNotificationEnabled(item.projectId, "waitlist_promoted"));
    for (const offer of planOffers({ ...item, hold, now })) {
      const given = await must(sb.rpc("offer_rsvp_place", { p_registration: offer.id, p_expires: offer.expiresAt }), "offer_rsvp_place");
      if (given) counts[offer.expiresAt ? "offered" : "confirmed"] += 1;
    }
  }
  const emailed = await emailOffers(sb, { baseUrl: guestBaseUrl(request), until });
  return { ...counts, emailed };
}
