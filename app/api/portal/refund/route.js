import { NextResponse } from "next/server";
import { getSessionMember } from "@/lib/portal/session";
import { fileRefund, refundOptions } from "@/lib/portal/refunds";
import { UUID_RE } from "@/lib/sourcing/server";

// Whether this buyer can get a refund on an order, and how much.
export async function GET(request) {
  const member = await getSessionMember();
  if (!member) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const orderId = new URL(request.url).searchParams.get("orderId") || "";
  if (!UUID_RE.test(orderId)) return NextResponse.json({ error: "Missing order." }, { status: 400 });
  try {
    const terms = await refundOptions(member.email, orderId);
    return terms ? NextResponse.json(terms) : NextResponse.json({ error: "Order not found." }, { status: 404 });
  } catch (e) {
    console.error("[portal.refund.terms]", e);
    return NextResponse.json({ error: "Couldn't load the refund terms." }, { status: 503 });
  }
}

export async function POST(request) {
  const member = await getSessionMember();
  if (!member) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const { orderId, reason } = await request.json().catch(() => ({}));
  if (!UUID_RE.test(String(orderId || ""))) return NextResponse.json({ error: "Missing order." }, { status: 400 });
  let res;
  try {
    res = await fileRefund({ email: member.email, name: member.name, orderId, reason });
  } catch (e) {
    console.error("[portal.refund]", e);
    return NextResponse.json({ error: "Couldn't submit your request. Please try again." }, { status: 503 });
  }
  if (res.error) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true, refunded: res.refunded });
}
