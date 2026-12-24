import { after, NextResponse } from "next/server";

import { channelFromParam } from "@/lib/pay/server";
import { fulfillCheckoutSession } from "@/lib/stripe/fulfill-checkout";
import { isDemoConfigured, isStripeConfigured } from "@/lib/stripe/server";
import { seatFields } from "@/lib/seating/seat_fields";
import { adminClient } from "@/lib/supabase/admin";
import { seatsForOrders } from "@/lib/supabase/order_seats";

async function isTransferred(orderId) {
  if (!orderId) return false;
  const { data, error } = await adminClient().from("event_orders").select("from:metadata->transferredFrom").eq("id", orderId).maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  return Boolean(data?.from);
}

export async function GET(request) {
  const sessionId = request.nextUrl.searchParams.get("session_id");
  if (!sessionId) {
    return NextResponse.json({ ok: false, error: "Missing session id." }, { status: 400 });
  }
  const channel = channelFromParam(request.nextUrl.searchParams.get("pay"));
  if (channel.kind === "demo" ? !isDemoConfigured() : !isStripeConfigured()) {
    return NextResponse.json({ ok: false, error: "Not configured." }, { status: 503 });
  }

  try {
    const result = await fulfillCheckoutSession(sessionId, {
      source: "return",
      defer: after,
      channel,
    });
    if (!result.ok) return NextResponse.json(result);
    // The page address outlives a transfer; the new holder's ticket must not show up in the old holder's browser.
    if (await isTransferred(result.orderId)) {
      return NextResponse.json({ ok: false, error: "You transferred this order to someone else, so its tickets are theirs now." });
    }
    const bought = await seatsForOrders([result.orderId]);
    return NextResponse.json({ ...result, ...seatFields(bought?.get(result.orderId)?.seats) });
  } catch (error) {
    console.error("[checkout.verify]", error);
    return NextResponse.json(
      { ok: false, retry: true, error: "We couldn't check your payment just now. Please don't pay again; check again in a minute." },
      { status: 502 },
    );
  }
}
