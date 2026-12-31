import { after, NextResponse } from "next/server";

import { channelFromParam } from "@/lib/pay/server";
import { fulfillCheckoutSession } from "@/lib/stripe/fulfill-checkout";
import { isDemoConfigured, isStripeConfigured } from "@/lib/stripe/server";
import { seatFields } from "@/lib/seating/seat_fields";
import { seatsForOrders } from "@/lib/supabase/order_seats";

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
      // The payment form asks with keep=1 while the buyer is still in it; anyone else is about to be told they weren't charged.
      closeUnpaid: request.nextUrl.searchParams.get("keep") !== "1",
    });
    if (!result.ok) return NextResponse.json(result);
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
