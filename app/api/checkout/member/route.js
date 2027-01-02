import { NextResponse } from "next/server";

import { accountAbilities, checkoutChannel } from "@/lib/checkout/channel";
import { buyerCurrencies } from "@/lib/events/currencies";
import { memberAtCheckout } from "@/lib/memberships/at_checkout";
import { UUID_RE } from "@/lib/sourcing/server";
import { getSaleEvent } from "@/lib/events/sale_event";

// Whether the organiser's payment account can do what the event offers: paying in parts, and paying in another currency.
async function paymentAbilities(event) {
  if (!event?.paymentPlan?.enabled && !buyerCurrencies(event).length) return null;
  const route = await checkoutChannel(event);
  return route.error ? null : accountAbilities(route);
}

// What the page needs before it can show the order's price: `member` is what the signed-in portal member's plans give them here,
// `can` is what the payment account can do. Checkout works both out again.
export async function GET(request) {
  const eventId = new URL(request.url).searchParams.get("eventId") || "";
  if (!UUID_RE.test(eventId)) return NextResponse.json({ member: null }, { status: 400 });
  try {
    const event = await getSaleEvent(eventId);
    if (!event) return NextResponse.json({ member: null });
    const [member, can] = await Promise.all([memberAtCheckout(event), paymentAbilities(event)]);
    if (!member) return NextResponse.json({ member: null, can });
    const { portalId: _id, ...shown } = member;
    return NextResponse.json({ member: shown, can });
  } catch (e) {
    console.error("[checkout.member]", e);
    return NextResponse.json({ member: null }, { status: 503 });
  }
}
