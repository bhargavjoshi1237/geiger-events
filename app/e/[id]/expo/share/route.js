import { rows } from "@/lib/conference/db";
import { expoVisitor, openStand } from "@/lib/conference/expo_server";
import { leadInput } from "@/lib/conference/input";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

// POST { id, name, email, company, phone, message, agreed: true }: a visitor shares their details with one stand.
export async function POST(request, { params }) {
  try {
    const visitor = await expoVisitor(request, (await params).id);
    if (!visitor.found || !visitor.open) return json({ error: "This page isn't open." }, 404);
    if (!(await allowHit(visitor.sb, `expo-share:${callerKey(request)}`, 60, 600))) return json({ error: "That's a lot at once. Wait a few minutes and try again." }, 429);
    const body = await request.json().catch(() => ({}));
    if (body?.agreed !== true) return json({ error: "Tick the box to agree to share your details." }, 400);
    const stand = await openStand(visitor, body.id);
    if (!stand) return json({ error: "That stand isn't on this page any more." }, 404);
    const input = leadInput(body);
    if (input.error) return json({ error: input.error }, 400);
    if (!(await allowHit(visitor.sb, `expo-share-to:${stand.id}:${input.contact.email}`, 5, 3600))) return json({ error: "You've already shared your details with them." }, 429);
    const result = await rows(visitor.sb.rpc("save_lead", { p_partner: stand.id, p_event: visitor.event.id, p_name: input.name, p_contact: input.contact, p_source: "form" }), "lead");
    return result.error ? json({ error: "That stand isn't on this page any more." }, 404) : json({ ok: true });
  } catch (error) {
    console.error("[expo.share]", error);
    return json({ error: "That didn't send. Try again." }, 500);
  }
}
