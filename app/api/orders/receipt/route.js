import { NextResponse } from "next/server";

import { ownBaseUrl } from "@/lib/net/return_url";
import { UUID_RE, userClient } from "@/lib/sourcing/server";
import { sendTicketConfirmation } from "@/lib/stripe/fulfill-checkout";

// Emails a buyer their order confirmation again. The order is read through the organiser's own session, so only its project's members can send it.
export async function POST(request) {
  const { orderId } = await request.json().catch(() => ({}));
  if (!UUID_RE.test(String(orderId || ""))) {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const session = await userClient(request);
  if (!session) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });

  const { data: order, error } = await session.sb
    .from("event_orders")
    .select("id, event_id, project_id, buyer_name, buyer_email, ticket_name, quantity, total")
    .eq("id", orderId)
    .maybeSingle();
  if (error) {
    console.error("[orders.receipt]", error.message);
    return NextResponse.json({ ok: false, error: "Couldn't load the order." }, { status: 500 });
  }
  if (!order) return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
  if (!order.buyer_email) return NextResponse.json({ ok: false, error: "This order has no email address." }, { status: 409 });

  const sent = await sendTicketConfirmation({
    orderId: order.id,
    eventId: order.event_id,
    to: order.buyer_email,
    name: order.buyer_name,
    ticketName: order.ticket_name,
    quantity: order.quantity,
    total: order.total,
    eventUrl: `${ownBaseUrl(request)}/e/${order.event_id}`,
  });
  if (!sent.ok) {
    const message = sent.skipped ? "Ticket emails are switched off for this project." : "The email couldn't be sent. Try again.";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
