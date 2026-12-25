import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { claimBy } from "@/lib/events/rsvp/email";
import { answersByQuestion, rsvpClosed, rsvpSettings, takesRsvp } from "@/lib/events/rsvp/rules";
import { loadRegistration } from "@/lib/events/rsvp/server";
import { readRsvpToken } from "@/lib/events/rsvp/token";
import { offerState } from "@/lib/registrations/waitlist_rules";
import { adminClient } from "@/lib/supabase/admin";
import { normalizeEvent } from "@/lib/supabase/events";
import ManageRsvp from "./manage_rsvp";

// A guest's own answer, opened from their email. Personal, so it's never indexed or cached.
export const dynamic = "force-dynamic";
export const metadata = { title: "Your RSVP · Geiger Events", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(eventId, token) {
  const id = readRsvpToken(decodeURIComponent(token));
  if (!id || !adminClient()) return null;
  const registration = await loadRegistration(id);
  if (!registration || registration.event_id !== eventId.toLowerCase()) return null;
  const { data: row, error } = await adminClient().rpc("unlocked_event", { p_event_id: registration.event_id });
  if (error) throw new Error(`unlocked_event: ${error.message}`);
  return row ? { registration, row, event: normalizeEvent(row) } : null;
}

export default async function RsvpPage({ params }) {
  const { id, token } = await params;
  const found = await load(id, token).catch((error) => {
    console.error("[e.rsvp]", error);
    return { failed: true };
  });
  if (!found || found.failed) {
    return (
      <GuestShell>
        <GuestNotice title={found?.failed ? "Couldn't load your RSVP" : "We couldn't find this RSVP"}>
          {found?.failed ? "Try again in a moment." : "The link may be incomplete, or the event has been removed. Open it from your email again."}
        </GuestNotice>
      </GuestShell>
    );
  }
  const { registration, row, event } = found;
  const offer = offerState({ status: registration.status, claimExpiresAt: registration.claim_expires_at });
  const bookUrl = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${event.id}?${new URLSearchParams({ approved: "1", email: registration.email, name: registration.name })}`;
  return (
    <GuestShell organizer={event.organizer}>
      <ManageRsvp
        event={event}
        token={decodeURIComponent(token)}
        when={eventWhen(row)}
        where={eventWhere(row)}
        closed={rsvpClosed(event)}
        canChange={rsvpSettings(event).allowChanges !== false}
        sells={!takesRsvp(event)}
        bookUrl={bookUrl}
        offer={offer === "held" ? { until: claimBy(registration.claim_expires_at, row.timezone) } : null}
        guest={{
          status: registration.status,
          position: registration.waitlist_position,
          initial: {
            attending: registration.metadata?.attending || "",
            response: registration.metadata?.response || (registration.status === "Cancelled" ? "no" : "yes"),
            name: registration.name,
            email: registration.email,
            plusOnes: registration.plus_ones || [],
            listed: registration.metadata?.listed === true,
            answers: answersByQuestion(event, { answers: registration.answers, dietary: registration.dietary || "", accessibility: registration.accessibility || "" }),
          },
        }}
      />
    </GuestShell>
  );
}
