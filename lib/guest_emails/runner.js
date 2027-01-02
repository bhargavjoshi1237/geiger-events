import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { sendNotificationEmail } from "@/lib/email/notifications";
import { rsvpEmail } from "@/lib/events/rsvp/email";
import { takesRsvp } from "@/lib/events/rsvp/rules";
import { rsvpUrl } from "@/lib/events/rsvp/token";
import { approvalEmail } from "@/lib/registrations/approval_email";
import { adminClient } from "@/lib/supabase/admin";

import { eventChanges, guestEmail, money } from "./copy.js";
import { notInstalled, sendOutcome, skipReason } from "./rules.js";

const BATCH = 40;
const AT_ONCE = 5;
const REGISTRATION_COLUMNS = "id,event_id,name,email,status,party_size,waitlist_position,metadata,deleted_at";
const ORDER_COLUMNS = "id,event_id,buyer_name,buyer_email,ticket_name,total,status,cancelled_at";

// Where links in guest emails point: the public site, never the host a scheduler happened to call.
export function guestBaseUrl(request) {
  const configured = process.env.GEIGER_OPERATIONS_PUBLIC_URL;
  if (configured) return configured.replace(/\/$/, "");
  const origin = process.env.NODE_ENV === "production" || !request ? SUITE_ORIGIN : new URL(request.url).origin;
  return `${origin}${process.env.NEXT_PUBLIC_BASE_PATH || ""}`;
}

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data || [];
}

const unique = (list) => [...new Set(list.filter(Boolean))];
const lower = (value) => String(value || "").trim().toLowerCase();

// Everything a batch refers to, read once.
async function loadContext(sb, mails) {
  const eventIds = unique(mails.map((m) => m.event_id));
  const emails = unique(mails.map((m) => m.to_email));
  const refundIds = unique(mails.map((m) => m.ref?.refundId));
  const orderIds = unique(mails.map((m) => m.ref?.orderId));
  const [events, people, named, refunds] = await Promise.all([
    eventIds.length ? rows(sb.from("events").select("*").in("id", eventIds), "events") : [],
    eventIds.length ? rows(sb.rpc("guest_email_context", { p_event_ids: eventIds, p_emails: emails }), "guests") : {},
    orderIds.length ? rows(sb.from("event_orders").select(ORDER_COLUMNS).in("id", orderIds), "order") : [],
    refundIds.length ? rows(sb.from("order_refunds").select("id,amount,status,deleted_at").in("id", refundIds), "refunds") : [],
  ]);
  const regIds = unique(mails.map((m) => m.ref?.registrationId));
  const byId = regIds.length ? await rows(sb.from("registrations").select(REGISTRATION_COLUMNS).in("id", regIds), "registration") : [];
  return {
    events: new Map(events.map((e) => [e.id, e])),
    registrationById: new Map(byId.map((r) => [r.id, r])),
    orderById: new Map(named.map((o) => [o.id, o])),
    refundById: new Map(refunds.filter((r) => !r.deleted_at && r.status === "Issued").map((r) => [r.id, r])),
    registrations: people.registrations || [],
    orders: people.orders || [],
  };
}

// The rendered message for one row: { skip } or { subject, html }.
export function composeMail(mail, context, { baseUrl, now = new Date() }) {
  const event = context.events.get(mail.event_id) || null;
  const mine = (list, field) => list.filter((r) => r.event_id === mail.event_id && lower(r[field]) === mail.to_email);
  const registration = context.registrationById.get(mail.ref?.registrationId) || mine(context.registrations, "email").find((r) => !r.deleted_at) || null;
  const orders = mine(context.orders, "buyer_email");
  const order = context.orderById.get(mail.ref?.orderId) || orders.find((o) => !o.cancelled_at && o.status !== "cancelled") || null;
  const refund = context.refundById.get(mail.ref?.refundId) || null;

  if (mail.kind === "organizer_alert") return mail.ref?.subject && mail.ref?.html ? { subject: mail.ref.subject, html: mail.ref.html } : { skip: "nothing to say" };
  const skip = skipReason(mail, { event, registration, orders, refund, now });
  if (skip) return { skip };

  const eventUrl = `${baseUrl}/e/${event.id}`;
  const guestName = registration?.name || order?.buyer_name || "";
  if (mail.kind === "registration_approved") {
    // With nothing to buy, an approved guest is simply going.
    if (registration && takesRsvp({ ...event.metadata, revenue: Number(event.revenue) })) {
      return rsvpEmail("Confirmed", {
        event, name: guestName, party: registration.party_size, url: rsvpUrl(baseUrl, event.id, registration.id),
        canChange: event.metadata?.rsvp?.allowChanges !== false,
        qrUrl: event.type === "Online" || registration.metadata?.attending === "online" ? "" : `${baseUrl}/api/checkout/registration/${registration.id}/qr`,
      });
    }
    const params = new URLSearchParams({ approved: "1", email: mail.to_email, ...(guestName ? { name: guestName } : {}) });
    return approvalEmail({ name: guestName, eventName: event.name, eventDate: event.event_date, url: `${eventUrl}?${params}` });
  }
  const code = order ? `${baseUrl}/api/checkout/ticket/${order.id}/qr` : registration ? `${baseUrl}/api/checkout/registration/${registration.id}/qr` : "";
  return guestEmail(mail.kind, {
    event,
    name: event.name || "your event",
    organizer: event.organizer || "",
    guestName,
    eventUrl,
    qrUrl: event.type === "Online" ? "" : code,
    position: registration?.waitlist_position || null,
    changes: mail.kind === "event_updated" ? eventChanges(mail.ref?.before || {}, event) : [],
    paid: orders.some((o) => Number(o.total) > 0),
    orderCode: order ? String(order.id).slice(0, 8).toUpperCase() : "",
    ticketName: order?.ticket_name || "",
    orderClosed: Boolean(order?.cancelled_at) || order?.status === "cancelled",
    amount: money(refund?.amount ?? mail.ref?.amount ?? order?.total, event.metadata?.payments?.currency),
    accessUrl: mail.ref?.accessUrl || "",
  });
}

async function sendOne(sb, mail, context, options) {
  let outcome;
  try {
    const message = composeMail(mail, context, options);
    if (!message || message.skip) {
      outcome = { status: "skipped", last_error: message?.skip || "unknown kind" };
    } else {
      const result = await sendNotificationEmail({
        projectId: mail.project_id,
        // A private page's link was asked for by the guest, so the switches don't apply.
        notification: mail.kind === "event_access_link" ? null : mail.kind,
        template: `events.${mail.kind}`,
        to: mail.to_email,
        subject: message.subject,
        html: message.html,
        idempotencyKey: `guest-email:${mail.id}`,
      });
      outcome = sendOutcome(result, mail.attempts);
    }
  } catch (error) {
    console.error("[guest_emails.send]", mail.kind, error);
    outcome = sendOutcome({ ok: false, error: error?.message }, mail.attempts);
  }
  const { error } = await sb
    .from("guest_emails")
    .update({ ...outcome, lease_until: null, updated_at: new Date().toISOString() })
    .eq("id", mail.id);
  if (error) console.error("[guest_emails.record]", error.message);
  return outcome.status;
}

// Sends whatever is due. Safe to call from several places at once: each row is claimed by one of them.
export async function runGuestEmails({ request = null, budgetMs = 40_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const options = { baseUrl: guestBaseUrl(request) };
  const counts = { sent: 0, skipped: 0, queued: 0, failed: 0 };
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    const { data: mails, error } = await sb.rpc("claim_guest_emails", { p_limit: BATCH });
    if (notInstalled(error)) return { ok: true, off: true };
    if (error) {
      console.error("[guest_emails.claim]", error.message);
      return { ok: false, error: "Couldn't read the queue.", ...counts };
    }
    if (!mails?.length) break;
    let context;
    try {
      context = await loadContext(sb, mails);
    } catch (e) {
      // The lease runs out and the rows are picked up again.
      console.error("[guest_emails.load]", e);
      return { ok: false, error: "Couldn't load the messages.", ...counts };
    }
    const queue = [...mails];
    const work = async () => {
      for (let mail = queue.shift(); mail; mail = queue.shift()) counts[await sendOne(sb, mail, context, options)] += 1;
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    if (mails.length < BATCH) break;
  }
  return { ok: true, ...counts };
}

// Marks a queued message as handled because the app has just sent it itself, so the queue doesn't repeat it.
export async function settleGuestEmail(dedupeKey, status = "sent") {
  const sb = adminClient();
  if (!sb) return;
  const at = new Date().toISOString();
  const { error } = await sb
    .from("guest_emails")
    .update({ status, sent_at: status === "sent" ? at : null, updated_at: at })
    .eq("dedupe_key", dedupeKey)
    .eq("status", "queued");
  if (error && !notInstalled(error)) console.error("[guest_emails.settle]", error.message);
}
