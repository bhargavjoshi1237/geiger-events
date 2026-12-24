import { eventGate } from "@/lib/events/page_access/server";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { notifySponsorEnquiry } from "@/lib/notifications/server";
import { adminClient } from "@/lib/supabase/admin";

import { eventById, rows } from "./db.js";
import { answerText, enquiryInput, enquiryRecipient } from "./enquiry.js";
import { factTable, p, sendConferenceEmail } from "./mail.js";

// Saves a sponsor's enquiry from the public page. { id } or { error, status }.
export async function saveEnquiry(sb, request, eventId, body) {
  const gate = await eventGate(request, eventId);
  if (!gate.found || !gate.open || (gate.draft && gate.via !== "staff")) return { error: "This event isn't taking sponsor enquiries.", status: 404 };
  const event = await eventById(sb, eventId);
  if (!event) return { error: "This event isn't taking sponsor enquiries.", status: 404 };
  const input = enquiryInput(body, event.metadata || {});
  if (input.error) return { error: input.error, status: input.closed ? 404 : 400 };
  // The same company pressing Send twice is one enquiry.
  const same = await rows(sb.from("sponsor_enquiries").select("id").eq("event_id", event.id).eq("email", input.values.email).eq("company", input.values.company).eq("spot_name", input.values.spot_name)
    .is("deleted_at", null).gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString()).limit(1), "enquiry");
  if (same.length) return { id: same[0].id };
  const [saved] = await rows(sb.from("sponsor_enquiries").insert({ ...input.values, project_id: event.project_id, event_id: event.id }).select("id"), "enquiry");
  return { id: saved.id };
}

async function tell(sb, enquiry, baseUrl) {
  const event = await eventById(sb, enquiry.event_id);
  if (!event || event.project_id !== enquiry.project_id) return true;
  // The bell keeps one entry per enquiry, so a second try doesn't add another.
  await notifySponsorEnquiry({ event: { id: event.id, name: event.name, projectId: event.project_id }, enquiryId: enquiry.id, company: enquiry.company || enquiry.contact_name || enquiry.email, spotName: enquiry.spot_name });
  const creator = event.created_by ? (await sb.auth.admin.getUserById(event.created_by)).data?.user?.email : "";
  const to = enquiryRecipient(event.metadata, creator);
  if (!to) return true;
  const answers = (Array.isArray(enquiry.answers) ? enquiry.answers : []).map((a) => [String(a?.label || "Answer"), answerText(a?.value)]);
  const result = await sendConferenceEmail({
    projectId: enquiry.project_id, notification: "sponsor_enquiry", to, organizer: "Geiger Events", replyTo: enquiry.email || undefined, key: `sponsor-enquiry-${enquiry.id}`,
    mail: {
      subject: `${enquiry.company || "A company"} wants to sponsor ${event.name}`,
      body: p("Someone filled in the form on your sponsor page.") + factTable([["Company", enquiry.company], ["Name", enquiry.contact_name], ["Email", enquiry.email], ["Asked about", enquiry.spot_name || "Any spot"], ...answers]),
      cta: { url: `${baseUrl}/project/${event.project_id}/allevents?event=${event.id}`, label: "Open the event" },
      footer: "Reply to this email to answer them. The enquiry is saved under Sponsor Enquiries in the event.",
    },
  });
  return Boolean(result.ok || result.skipped);
}

// Tells the organizer about enquiries nobody has heard of yet. Runs right after one comes in and again every few minutes for any that failed.
export async function runSponsorEnquiries({ request = null } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const baseUrl = guestBaseUrl(request);
  const counts = { told: 0, failed: 0 };
  for (const enquiry of await rows(sb.rpc("claim_sponsor_enquiries", { p_limit: 20 }), "enquiries")) {
    const ok = await tell(sb, enquiry, baseUrl).catch((error) => {
      console.error("[sponsor.enquiry]", enquiry.id, error);
      return false;
    });
    counts[ok ? "told" : "failed"] += 1;
    if (ok) await rows(sb.from("sponsor_enquiries").update({ told_at: new Date().toISOString() }).eq("id", enquiry.id).select("id"), "told");
  }
  return counts;
}
