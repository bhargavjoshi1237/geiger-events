import { NextResponse } from "next/server";

import { sendNotificationEmail } from "@/lib/email/notifications";
import { takesRsvp } from "@/lib/events/rsvp/rules";
import { loadEventRow, loadRegistration, sendRsvpEmail } from "@/lib/events/rsvp/server";
import { settleGuestEmail } from "@/lib/guest_emails/runner";
import { ownBaseUrl } from "@/lib/net/return_url";
import { approvalEmail } from "@/lib/registrations/approval_email";
import { UUID_RE, userClient } from "@/lib/sourcing/server";
import { getEvent } from "@/lib/supabase/events";

// Emails an approved guest: their place where there is nothing to buy, or their link to finish booking. The caller names a registration only:
// it is read through their own session, so nobody can mail a stranger or choose the link.
export async function POST(request) {
  const { registrationId } = await request.json().catch(() => ({}));
  if (!UUID_RE.test(String(registrationId || ""))) {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const session = await userClient(request);
  if (!session) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });

  const { data: reg, error } = await session.sb
    .from("registrations")
    .select("event_id, name, email, status")
    .eq("id", registrationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[registrations.approval-email]", error.message);
    return NextResponse.json({ ok: false, error: "Couldn't load the registration." }, { status: 500 });
  }
  if (!reg) return NextResponse.json({ ok: false, error: "Registration not found." }, { status: 404 });
  if (!reg.email || reg.status !== "Confirmed") {
    return NextResponse.json({ ok: false, error: "This guest isn't approved, or has no email address." }, { status: 409 });
  }

  const event = await getEvent(reg.event_id, { client: session.sb });
  if (!event) return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404 });

  if (takesRsvp(event)) {
    const [row, registration] = await Promise.all([loadEventRow(event.id), loadRegistration(registrationId)]);
    const sent = await sendRsvpEmail("Confirmed", { event: row, registration, baseUrl: ownBaseUrl(request) });
    if (sent.ok) await settleGuestEmail(`registration:${registrationId}:Confirmed`);
    return NextResponse.json({ ok: sent.ok, skipped: sent.skipped, error: sent.error });
  }

  const params = new URLSearchParams({ approved: "1", email: reg.email });
  if (reg.name) params.set("name", reg.name);
  const res = await sendNotificationEmail({
    projectId: event.projectId,
    notification: "registration_approved",
    template: "events.registration_approved",
    to: reg.email,
    ...approvalEmail({
      name: reg.name,
      eventName: event.name,
      eventDate: event.date,
      url: `${ownBaseUrl(request)}/e/${event.id}?${params}`,
    }),
  });
  // The database queued the same news in case this page closed before sending it.
  if (res.ok) await settleGuestEmail(`registration:${registrationId}:Confirmed`);
  return NextResponse.json({ ok: res.ok, skipped: res.skipped, error: res.error });
}
