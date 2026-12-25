import { NextResponse } from "next/server";

import { startMembershipCheckout } from "@/lib/memberships/checkout";
import { ownReturnUrl } from "@/lib/net/return_url";
import { enrollMembership, getPlanForPurchase, membershipState } from "@/lib/portal/memberships";
import { getSessionMember } from "@/lib/portal/session";
import { isStripeConfigured } from "@/lib/stripe/server";

const refuse = (error, status) => NextResponse.json({ error }, { status });

export async function POST(request) {
  const member = await getSessionMember();
  if (!member) return refuse("Not signed in.", 401);
  const { planId, returnUrl } = await request.json().catch(() => ({}));
  if (!planId) return refuse("Missing plan.", 400);

  try {
    const { plan, buyable } = await getPlanForPurchase(planId);
    if (!plan || !buyable) return refuse("This membership isn't available.", 404);
    if ((await membershipState(member.email, plan.id)).held) return refuse("You already hold this membership.", 409);

    if (plan.price <= 0) {
      const res = await enrollMembership({ email: member.email, name: member.name, plan });
      return res ? NextResponse.json({ enrolled: true, planName: plan.name }) : refuse("We couldn't start your membership. Please try again.", 500);
    }

    if (!isStripeConfigured()) return refuse("Online payments aren't configured.", 503);
    const base = ownReturnUrl(request, returnUrl)?.split("#")[0];
    if (!base) return refuse("Missing return URL.", 400);
    const sep = base.includes("?") ? "&" : "?";
    const started = await startMembershipCheckout({
      plan,
      member,
      successUrl: `${base}${sep}membership_session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${base}${sep}membership_canceled=1`,
    });
    return started.error ? refuse(started.error, started.status) : NextResponse.json({ url: started.url });
  } catch (e) {
    console.error("[portal.membership.checkout]", e);
    return refuse("Couldn't start checkout.", 502);
  }
}
