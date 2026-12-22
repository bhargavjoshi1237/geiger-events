import { NextResponse } from "next/server";
import { getSessionMember } from "@/lib/portal/session";
import { enrollFromSession } from "@/lib/portal/memberships";
import { getStripe, isStripeConfigured } from "@/lib/stripe/server";

export async function POST(request) {
  const member = await getSessionMember();
  if (!member) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const { sessionId } = await request.json().catch(() => ({}));
  if (!sessionId) {
    return NextResponse.json({ error: "Missing session." }, { status: 400 });
  }
  if (!isStripeConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }

  let session;
  try {
    session = await getStripe().checkout.sessions.retrieve(sessionId);
  } catch (e) {
    console.error("[portal.membership.verify]", e);
    return NextResponse.json({ error: "Session not found." }, { status: 404 });
  }

  const meta = session.metadata || {};
  if (
    meta.kind !== "membership" ||
    String(meta.email || "").toLowerCase() !== String(member.email).toLowerCase()
  ) {
    return NextResponse.json({ error: "Session mismatch." }, { status: 403 });
  }
  if (session.payment_status !== "paid") {
    return NextResponse.json({ enrolled: false, status: session.payment_status });
  }

  const res = await enrollFromSession(session);
  if (!res) {
    return NextResponse.json(
      { error: "Your payment went through, but we couldn't start your membership. Please contact support." },
      { status: 500 },
    );
  }
  return NextResponse.json({ enrolled: true, planName: res.name });
}
