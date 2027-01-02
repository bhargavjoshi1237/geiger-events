import { sponsorshipStatus, startSponsorship } from "@/lib/conference/sponsorship_server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const FAILED = "The payment page didn't open, and you haven't been charged. Please try again in a moment.";

// POST { spotId, values, consent, replaces }: holds a package and answers with Stripe's page. The price is never read from the request.
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const sb = adminClient();
    if (!sb) return json({ error: FAILED }, 503);
    if (!(await allowHit(sb, `sponsor-buy:${callerKey(request)}`, 8, 3600))) return json({ error: "That's a lot of tries. Wait an hour and try again." }, 429);
    const body = await request.json().catch(() => null);
    // The fax field is filled in only by scripts; people never see it.
    if (!body || body.fax) return json({ error: FAILED }, 400);
    const { error, status, url, id: orderId } = await startSponsorship(sb, request, id, body);
    return error ? json({ error }, status) : json({ ok: true, url, id: orderId });
  } catch (error) {
    console.error("[sponsor.buy]", error);
    return json({ error: FAILED }, 503);
  }
}

// GET ?order=: how a purchase stands, for the page the buyer comes back to.
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const sb = adminClient();
    if (!sb) return json({ error: "Try again in a moment." }, 503);
    if (!(await allowHit(sb, `sponsor-status:${callerKey(request)}`, 300, 3600))) return json({ error: "Try again later." }, 429);
    const found = await sponsorshipStatus(sb, id, new URL(request.url).searchParams.get("order"));
    return found.error ? json({ error: found.error }, found.status) : json(found);
  } catch (error) {
    console.error("[sponsor.status]", error);
    return json({ error: "Try again in a moment." }, 503);
  }
}
