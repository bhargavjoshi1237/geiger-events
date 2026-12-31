import { sendNotificationEmail } from "@/lib/email/notifications";
import { settleGuestEmail, guestBaseUrl } from "@/lib/guest_emails/runner";
import { waitlistEmail } from "@/lib/waitlist/copy";

export const waitlistUrl = (entry) => `${guestBaseUrl()}/e/${entry.event_id}/waitlist?t=${entry.access_token}`;

// Which switch on the organiser's Emails screen covers each message. News about a guest's own card always goes out.
const SWITCH = { joined: "waitlist_joined", offered: "waitlist_promoted" };
const TEMPLATE = { offered: "events.waitlist_promoted" };

// Tells a guest what happened to their place. Never throws: the place matters more than the email.
export async function tellGuest(kind, entry, event) {
  if (!entry.email) return;
  try {
    const result = await sendNotificationEmail({
      projectId: event.projectId,
      notification: SWITCH[kind],
      template: TEMPLATE[kind] || "events.waitlist_joined",
      to: entry.email,
      // One of each kind per hold or offer. A link that's asked for again goes out at most every ten minutes.
      idempotencyKey: `waitlist:${kind}:${entry.id}:${entry.pay_ref || entry.offer_until || (kind === "link" ? Math.floor(Date.now() / 600_000) : "")}`,
      ...waitlistEmail(kind, { entry, event, url: waitlistUrl(entry) }),
    });
    // The guest emails queue has the same news lined up.
    if (kind === "joined" && result.ok) await settleGuestEmail(`registration:${entry.registration_id}:Waitlisted`);
  } catch (error) {
    console.error("[waitlist.email]", kind, entry.id, error);
  }
}
