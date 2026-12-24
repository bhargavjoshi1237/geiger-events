import { NextResponse } from "next/server";
import { getSessionMember } from "@/lib/portal/session";
import {
  listMemberOrders,
  listMemberMemberships,
  listMemberEntitlements,
  ticketsFromOrders,
} from "@/lib/portal/reads";
import { listOffers } from "@/lib/orders/transfers";
import { listMemberRefunds } from "@/lib/portal/refunds";

export async function GET() {
  const member = await getSessionMember();
  if (!member) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const [orders, memberships, refunds, offers] = await Promise.all([
    listMemberOrders(member.email),
    listMemberMemberships(member.email),
    listMemberRefunds(member.email),
    listOffers(member.email).catch((e) => {
      console.error("[portal.offers]", e);
      return [];
    }),
  ]);

  // A failed read must not look like an empty account.
  if (!orders || !memberships) {
    return NextResponse.json({ error: "Couldn't load your account. Try again." }, { status: 503 });
  }

  const withRefund = orders.map((o) => ({ ...o, refund: refunds[o.id] || null }));

  const entitlements = await listMemberEntitlements(withRefund);

  return NextResponse.json({
    orders: withRefund,
    memberships,
    offers,
    entitlements,
    tickets: ticketsFromOrders(withRefund).map((t) => ({
      ...t,
      entitlements: entitlements[t.id] || [],
    })),
  });
}
