import { NextResponse } from "next/server";

import { memberAtCheckout } from "@/lib/memberships/at_checkout";
import { UUID_RE } from "@/lib/sourcing/server";
import { getSaleEvent } from "@/lib/events/sale_event";

// What the signed-in portal member's plans give them at this event, so the page can show it. Checkout works it out again.
export async function GET(request) {
  const eventId = new URL(request.url).searchParams.get("eventId") || "";
  if (!UUID_RE.test(eventId)) return NextResponse.json({ member: null }, { status: 400 });
  try {
    const event = await getSaleEvent(eventId);
    const member = event ? await memberAtCheckout(event) : null;
    if (!member) return NextResponse.json({ member: null });
    const { portalId: _id, ...shown } = member;
    return NextResponse.json({ member: shown });
  } catch (e) {
    console.error("[checkout.member]", e);
    return NextResponse.json({ member: null }, { status: 503 });
  }
}
