import { NextResponse } from "next/server";

import { getSaleEvent } from "@/lib/events/sale_event";
import { adminClient } from "@/lib/supabase/admin";
import { joinWaitlist } from "@/lib/waitlist/guest";

// POST { eventId, ticketId, quantity, name, email, formCode }: puts a guest on a sold-out event's waiting list.
export async function POST(request) {
  if (!adminClient()) return NextResponse.json({ ok: false, error: "The waitlist isn't available right now." }, { status: 503 });
  const body = await request.json().catch(() => null);
  if (!body?.eventId) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  try {
    const event = await getSaleEvent(body.eventId);
    if (!event) return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404 });
    const result = await joinWaitlist(event, body, request);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("[waitlist.join]", error);
    return NextResponse.json({ ok: false, error: "We couldn't add you to the waitlist. Please try again." }, { status: 502 });
  }
}
