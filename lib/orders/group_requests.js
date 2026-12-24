import { sendSuiteEmail } from "@/lib/email/client";
import { emailPattern } from "@/lib/portal/email_pattern";
import { emailShell, escapeHtml, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// Group orders in events.group_purchases: the ones waiting for the organiser, and a line for every one that was placed.

const table = () => adminClient().from("group_purchases");
const WAITING = "Your group order is with the organiser. Once they approve it, order again here with the same email address and number of tickets.";

// Whether this buyer's group order may go ahead. The first try files a request for the organiser instead.
export async function groupApproval(event, { name, email, ticketName, qty, total }) {
  if (!email) return { approved: false, message: "The organiser approves group orders. Please use the normal checkout so they know who you are." };
  const { data, error } = await table()
    .select("id, status, seats, metadata")
    .eq("event_id", event.id)
    .ilike("organizer_email", emailPattern(email))
    .is("metadata->>orderId", null)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(`Load group requests: ${error.message}`);
  const approved = data.find((r) => r.status === "Confirmed" && r.seats >= qty);
  if (approved) return { approved: true, id: approved.id };
  const waiting = data.find((r) => r.status === "Pending");
  const row = { organizer_name: String(name || "").slice(0, 200), seats: qty, total, metadata: { ticket: ticketName, requested: true } };
  const saved = waiting
    ? await table().update(row).eq("id", waiting.id).eq("status", "Pending")
    : await table().insert({ ...row, project_id: event.projectId, event_id: event.id, organizer_email: String(email).trim().toLowerCase(), status: "Pending" });
  if (saved.error) throw new Error(`Save group request: ${saved.error.message}`);
  return { approved: false, message: WAITING };
}

// Puts a placed group order on the list. A second call for the same order changes nothing.
export async function recordGroupOrder(event, { id = null, name, email, qty, total, orderId }) {
  try {
    if (id) {
      const { data, error } = await table().update({ total, metadata: { requested: true, orderId } }).eq("id", id).eq("event_id", event.id).select("id");
      if (error) throw new Error(error.message);
      if (data.length) return;
    }
    const { error } = await table().insert({
      project_id: event.projectId,
      event_id: event.id,
      organizer_name: String(name || "").slice(0, 200),
      organizer_email: String(email || "").trim().toLowerCase(),
      seats: qty,
      total,
      status: "Confirmed",
      metadata: { orderId },
    });
    if (error && error.code !== "23505") throw new Error(error.message);
  } catch (error) {
    console.error("[orders.group]", orderId, error);
  }
}

// The organiser's answer to a waiting request; the buyer hears by email either way.
export async function decideGroupRequest(id, { approve, base }) {
  const { data, error } = await table()
    .update({ status: approve ? "Confirmed" : "Cancelled" })
    .eq("id", id)
    .eq("status", "Pending")
    .is("deleted_at", null)
    .select("id, event_id, organizer_name, organizer_email, seats, event:events(name)");
  if (error) throw new Error(`Answer group request: ${error.message}`);
  if (!data.length) return { error: "This request has already been answered.", status: 409 };
  const [row] = data;
  const name = row.event?.name || "the event";
  const sent = await sendSuiteEmail({
    template: "events.group_order",
    to: row.organizer_email,
    subject: approve ? `Your group order for ${name} is approved` : `Your group order for ${name}`,
    html: emailShell({
      eyebrow: "Geiger Events · Group order",
      heading: approve ? "Your group order is approved" : "Your group order wasn't approved",
      body: [
        `Hi ${row.organizer_name || "there"},`,
        approve
          ? `The organiser approved your group order of up to ${row.seats} tickets for ${name}. No tickets are held until you order, so go back to the event page and book with this email address.`
          : `The organiser couldn't approve your group order of ${row.seats} tickets for ${name}. You weren't charged.`,
      ]
        .map((line) => paragraph(escapeHtml(line)))
        .join(""),
      cta: approve && row.event_id ? { url: `${base}/e/${row.event_id}`, label: "Book the tickets" } : null,
      footer: "Sent by Geiger Events on behalf of the event organiser.",
    }),
    idempotencyKey: `group:${id}:${approve ? "approved" : "declined"}`,
  });
  return { answer: approve ? "Confirmed" : "Cancelled", emailed: Boolean(sent?.ok) };
}
