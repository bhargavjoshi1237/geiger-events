import { NextResponse } from "next/server";

import { channelFromParam, stripeForChannel } from "@/lib/pay/server";

// Express Lane asks for the buyer's name beside the card, after the session was opened. Saved on the session, so the
// webhook has it too. The session id is the bearer secret, as it is for /api/checkout/verify.
export async function POST(request) {
  const { sessionId, pay, name } = await request.json().catch(() => ({}));
  const value = String(name || "").trim().slice(0, 200);
  if (!sessionId || !value) return NextResponse.json({ error: "Enter your name." }, { status: 400 });

  try {
    const { stripe, options } = stripeForChannel(channelFromParam(pay));
    const session = await stripe.checkout.sessions.retrieve(String(sessionId), {}, options);
    if (session.status !== "open" || session.metadata?.express !== "1") {
      return NextResponse.json({ error: "This payment has already finished. Please refresh the page." }, { status: 409 });
    }
    await stripe.checkout.sessions.update(session.id, { metadata: { name: value } }, options);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[checkout.name]", error?.message);
    return NextResponse.json({ error: "Couldn't save your name. Please try again." }, { status: 502 });
  }
}
