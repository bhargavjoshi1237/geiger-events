import { after, NextResponse } from "next/server";

import { fulfillPayment } from "@/lib/checkout/fulfill";
import { isGateway } from "@/lib/pay/gateway_names";
import { isDemoConfigured, isStripeConfigured } from "@/lib/stripe/server";
import { loadPayment } from "@/lib/checkout/payments";
import { seatFields } from "@/lib/seating/seat_fields";
import { seatsForOrders } from "@/lib/supabase/order_seats";

// The payment that was open beside the one the buyer used, e.g. PayPal beside the card form: closed, so it can't go through later.
async function closeOther(value) {
  const [name, id] = String(value).split(":");
  await loadPayment(name, id, { closeUnpaid: true }).catch((error) => console.error("[checkout.verify] other payment", name, error?.message));
}

export async function GET(request) {
  const sessionId = request.nextUrl.searchParams.get("session_id");
  if (!sessionId) {
    return NextResponse.json({ ok: false, error: "Missing session id." }, { status: 400 });
  }
  const name = request.nextUrl.searchParams.get("pay");
  if (!isGateway(name) && !(name === "demo" ? isDemoConfigured() : isStripeConfigured())) {
    return NextResponse.json({ ok: false, error: "Not configured." }, { status: 503 });
  }

  try {
    // The payment form asks with keep=1 while the buyer is still in it; anyone else is about to be told they weren't charged.
    const closeUnpaid = request.nextUrl.searchParams.get("keep") !== "1";
    const ask = (from, id) => fulfillPayment(from, id, { source: "return", defer: after, closeUnpaid });
    let result = await ask(name, sessionId);
    const instead = request.nextUrl.searchParams.get("instead");
    if (instead && (result.ok || result.paid)) after(() => closeOther(instead));
    else if (instead && !result.retry) {
      // Nothing was paid here, but a lost connection may have hidden that the other one was. `used` tells the page.
      const [pay, id] = instead.split(":");
      const other = await ask(pay, id);
      if (other.ok || other.paid || other.retry) result = { ...other, used: { sessionId: id, pay } };
    }
    if (!result.ok || !result.orderId) return NextResponse.json(result);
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
