import { changeRegistration, loadWatch, openRoom, watchVisitor } from "@/lib/live/watch_server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

async function visit(request, params) {
  const visitor = await watchVisitor(request, (await params).id);
  if (!visitor.found) return { refused: json({ error: "This page isn't open." }, 404) };
  if (!visitor.open) return { refused: json({ error: "Open the event page first. It needs a password or an invitation." }, 403) };
  return { visitor };
}
const listing = async (visitor) => ({ items: (await loadWatch(visitor)).items, signedIn: visitor.emails.length > 0, guest: visitor.guest, email: visitor.email });

// GET: what this visitor can watch. POST { roomId, action: "open" | "register" | "leave" }.
export async function GET(request, { params }) {
  try {
    const { visitor, refused } = await visit(request, params);
    if (refused) return refused;
    if (!(await allowHit(visitor.sb, `watch-read:${callerKey(request)}`, 1200, 600))) return json({ error: "Too many requests. Wait a few minutes and try again." }, 429);
    return json(await listing(visitor));
  } catch (error) {
    console.error("[watch.read]", error);
    return json({ error: "Couldn't load the page. Try again." }, 500);
  }
}

export async function POST(request, { params }) {
  try {
    const { visitor, refused } = await visit(request, params);
    if (refused) return refused;
    if (!(await allowHit(visitor.sb, `watch:${callerKey(request)}`, 600, 600))) return json({ error: "That's a lot at once. Wait a few minutes and try again." }, 429);
    const body = await request.json().catch(() => ({}));
    const result = body?.action === "register" || body?.action === "leave" ? await changeRegistration(visitor, body.roomId, body.action) : await openRoom(visitor, body?.roomId);
    if (result.error) return json({ error: result.error }, result.status);
    return json(result.player ? result : { ...result, ...(await listing(visitor)) });
  } catch (error) {
    console.error("[watch.open]", error);
    return json({ error: "That didn't work. Try again." }, 500);
  }
}
