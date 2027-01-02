import { after } from "next/server";

import { runSponsorEnquiries, saveEnquiry } from "@/lib/conference/enquiry_server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

// POST { spotId, values, consent }: a company asks about sponsoring the event.
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const sb = adminClient();
    if (!sb) return json({ error: "That didn't send. Please try again in a moment." }, 503);
    if (!(await allowHit(sb, `sponsor-enquiry:${callerKey(request)}`, 10, 3600))) return json({ error: "That's a lot of enquiries. Wait an hour and try again." }, 429);
    const body = await request.json().catch(() => ({}));
    // Filled in only by scripts; people never see this field.
    if (body?.fax) return json({ ok: true });
    const saved = await saveEnquiry(sb, request, id, body);
    if (saved.error) return json({ error: saved.error }, saved.status);
    after(() => runSponsorEnquiries({ request }).catch((error) => console.error("[sponsor.enquiry.tell]", error)));
    return json({ ok: true });
  } catch (error) {
    console.error("[sponsor.enquiry]", error);
    return json({ error: "That didn't send. Please try again in a moment." }, 503);
  }
}
