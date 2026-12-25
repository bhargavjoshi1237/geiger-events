import { paperInput } from "@/lib/conference/input";
import { callVisitor, submitPaper } from "@/lib/conference/paper_server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

// POST: a talk proposal from the public form.
export async function POST(request, { params }) {
  try {
    const visitor = await callVisitor(request, (await params).id);
    if (!visitor.found || !visitor.open) return json({ error: "The call for papers has closed." }, 409);
    if (!(await allowHit(visitor.sb, `cfp:${callerKey(request)}`, 20, 3600))) return json({ error: "That's a lot at once. Wait an hour and try again." }, 429);
    const body = await request.json().catch(() => ({}));
    // Filled in only by scripts; people never see this field.
    if (body?.fax) return json({ ok: true, sent: true });
    const input = paperInput(body, { tracks: visitor.call.tracks || [] });
    if (input.error) return json(input, 400);
    if (!(await allowHit(visitor.sb, `cfp-from:${visitor.event.id}:${input.values.email}`, 10, 86_400))) return json({ error: "You've sent a lot of talks today. Try again tomorrow." }, 429);
    const result = await submitPaper(visitor, input.values, request);
    return result.error ? json(result, 409) : json({ ok: true, ...result });
  } catch (error) {
    console.error("[conference.paper.submit]", error);
    return json({ error: "That didn't send. Your text is still here, so try again." }, 500);
  }
}
