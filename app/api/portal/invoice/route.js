import { NextResponse } from "next/server";

import { ownBaseUrl } from "@/lib/net/return_url";
import { invoiceUrl, issueInvoice } from "@/lib/orders/invoices";
import { memberOrder } from "@/lib/orders/transfers";
import { getSessionMember } from "@/lib/portal/session";
import { UUID_RE } from "@/lib/sourcing/server";

const refuse = (error, status) => NextResponse.json({ error }, { status });

// POST { orderId }: the signed-in buyer's own invoice, issued the first time they ask.
export async function POST(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const { orderId } = await request.json().catch(() => ({}));
  if (!UUID_RE.test(String(orderId || ""))) return refuse("Missing order.", 400);
  try {
    const found = await memberOrder(member.email, orderId);
    if (!found) return refuse("Order not found.", 404);
    const group = found.order.metadata?.group;
    if (group?.id && String(group.organizer || "").toLowerCase() !== String(member.email).toLowerCase()) {
      return refuse("Someone else paid for this ticket, so the invoice is theirs.", 403);
    }
    const issued = await issueInvoice(orderId);
    if (!issued || issued.error) return refuse(issued?.error || "Order not found.", issued?.status || 404);
    return NextResponse.json({ url: invoiceUrl(ownBaseUrl(request), issued.invoice) });
  } catch (e) {
    console.error("[portal.invoice]", e);
    return refuse("We couldn't open your invoice. Please try again.", 503);
  }
}
