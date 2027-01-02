import { agendaVisitor, changePlace, loadAgenda } from "@/lib/agenda/server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

// GET: the agenda as this visitor may see it. POST { sessionId, action: "join" | "leave" }: changes their own schedule.
async function visit(request, params) {
  const { id: eventId } = await params;
  const visitor = await agendaVisitor(request, eventId);
  if (!visitor.found) return { refused: json({ error: "This agenda isn't open." }, 404) };
  if (!visitor.open) return { refused: json({ error: "Open the event page first. It needs a password or an invitation." }, 403) };
  return { visitor };
}

export async function GET(request, { params }) {
  try {
    const { visitor, refused } = await visit(request, params);
    if (refused) return refused;
    if (!(await allowHit(visitor.sb, `agenda-read:${callerKey(request)}`, 240, 600))) return json({ error: "Too many requests. Wait a few minutes and try again." }, 429);
    return json({ sessions: await loadAgenda(visitor), signedIn: visitor.emails.length > 0, guest: visitor.guest, email: visitor.email });
  } catch (error) {
    console.error("[agenda.read]", error);
    return json({ error: "Couldn't load the agenda. Try again." }, 500);
  }
}

export async function POST(request, { params }) {
  try {
    const { visitor, refused } = await visit(request, params);
    if (refused) return refused;
    // One venue's Wi-Fi shares an address, so the limit per network is roomy and the one per person is tight.
    if (!(await allowHit(visitor.sb, `agenda:${callerKey(request)}`, 600, 600)) || !(await allowHit(visitor.sb, `agenda-me:${visitor.email || callerKey(request)}`, 60, 600))) return json({ error: "That's a lot of changes at once. Wait a few minutes and try again." }, 429);
    const body = await request.json().catch(() => ({}));
    const result = await changePlace(visitor, body?.sessionId, body?.action === "leave" ? "leave" : "join");
    if (result.error) return json({ error: result.error, sessions: await loadAgenda(visitor) }, result.code);
    return json({ status: result.status, sessions: await loadAgenda(visitor) });
  } catch (error) {
    console.error("[agenda.change]", error);
    return json({ error: "That didn't save. Try again." }, 500);
  }
}
