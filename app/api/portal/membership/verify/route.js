import { NextResponse } from "next/server";

import { findMembershipSession } from "@/lib/memberships/checkout";
import { confirmChannel } from "@/lib/pay/server";
import { enrollFromSession } from "@/lib/portal/memberships";
import { getSessionMember } from "@/lib/portal/session";
import { isStripeConfigured } from "@/lib/stripe/server";

export async function POST(request) {
  const member = await getSessionMember();
  if (!member) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const { sessionId } = await request.json().catch(() => ({}));
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId || "")) {
    return NextResponse.json({ error: "Missing session." }, { status: 400 });
  }
  if (!isStripeConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }

  try {
    const found = await findMembershipSession(sessionId);
    if (!found) return NextResponse.json({ error: "Session not found." }, { status: 404 });
    const { session, channel } = found;
    const meta = session.metadata || {};
    if (meta.kind !== "membership" || String(meta.email || "").toLowerCase() !== String(member.email).toLowerCase()) {
      return NextResponse.json({ error: "Session mismatch." }, { status: 403 });
    }
    if (session.payment_status !== "paid") {
      return NextResponse.json({ enrolled: false, status: session.payment_status });
    }
    const res = await enrollFromSession(session, { channel, confirm: confirmChannel });
    if (res) return NextResponse.json({ enrolled: true, planName: res.name });
  } catch (e) {
    console.error("[portal.membership.verify]", e);
  }
  return NextResponse.json(
    { error: "We couldn't confirm your membership yet. If you paid, it starts by itself in a few minutes; please don't pay again." },
    { status: 502 },
  );
}
