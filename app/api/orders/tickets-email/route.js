import { NextResponse } from "next/server";

import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { ownBaseUrl } from "@/lib/net/return_url";
import { UUID_RE, userClient } from "@/lib/sourcing/server";
import { authorizeEventAction } from "@/lib/staff_access/access";
import { ApiError } from "@/lib/staff_access/errors";
import { sendTicketConfirmation } from "@/lib/stripe/fulfill-checkout";

const RESEND_GAP_MS = 5_000;

const fail = (error, status) => NextResponse.json({ ok: false, error }, { status });

const NOT_SENT = {
  off: "Ticket emails are switched off for this project.",
  failed: "The email couldn't be sent. Please try again.",
};

// POST { orderId } — an organiser emails a buyer their tickets again, for example after giving or moving a seat.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!UUID_RE.test(String(body?.orderId || ""))) return fail("Invalid request.", 400);
  try {
    const session = await userClient(request);
    if (!session) return fail("Sign in to continue.", 401);
    const { data: order, error } = await session.sb
      .from("event_orders")
      .select("id,event_id,project_id,buyer_name,buyer_email,ticket_name,quantity,total,metadata")
      .eq("id", body.orderId)
      .maybeSingle();
    if (error) {
      console.error("[orders.tickets-email]", error.message);
      return fail("Couldn't load the order. Nothing was sent.", 503);
    }
    if (!order) return fail("Order not found.", 404);

    // Gives a member who has never opened the team screen the role their organization implies.
    await session.sb.rpc("rbac_ensure_membership", { p_project_id: order.project_id, p_default_role: null });
    await authorizeEventAction({ kind: "staff", id: session.user.id }, order.event_id, CONTROL_CAPABILITIES.edit);

    const to = order.buyer_email;
    if (!to) return fail("This order has no email address.", 409);
    const last = order.metadata?.ticketEmail;
    if (last?.at && Date.now() - new Date(last.at).getTime() < RESEND_GAP_MS) {
      return fail("Just sent. Please wait a few seconds before sending it again.", 429);
    }

    const result = await sendTicketConfirmation({
      orderId: order.id,
      eventId: order.event_id,
      to,
      name: order.buyer_name,
      ticketName: order.ticket_name,
      quantity: order.quantity,
      total: order.total,
      eventUrl: last?.eventUrl || `${ownBaseUrl(request)}/e/${order.event_id}`,
    });
    const status = result.ok ? "sent" : result.skipped ? "off" : "failed";
    return NextResponse.json({ ok: result.ok === true, status, to, ...(NOT_SENT[status] ? { error: NOT_SENT[status] } : {}) });
  } catch (error) {
    if (error instanceof ApiError) return fail(error.message, error.status);
    console.error("[orders.tickets-email]", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}
