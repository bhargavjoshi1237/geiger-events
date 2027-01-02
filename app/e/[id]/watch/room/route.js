import { roomPurchaseStatus } from "@/lib/live/room_sales_server";
import { buyRoom, changeRegistration, loadWatch, openRoom, watchVisitor } from "@/lib/live/watch_server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { ownBaseUrl } from "@/lib/net/return_url";
import { json } from "@/lib/sourcing/server";

async function visit(request, params) {
  const visitor = await watchVisitor(request, (await params).id);
  if (!visitor.found) return { refused: json({ error: "This page isn't open." }, 404) };
  if (!visitor.open) return { refused: json({ error: "Open the event page first. It needs a password or an invitation." }, 403) };
  return { visitor };
}
const listing = async (visitor) => ({ items: (await loadWatch(visitor)).items, signedIn: visitor.emails.length > 0, guest: visitor.guest, email: visitor.email });

function act(visitor, body, request) {
  if (body.action === "register" || body.action === "leave") return changeRegistration(visitor, body.roomId, body.action);
  if (body.action === "buy" || body.action === "rent") return buyRoom(visitor, { roomId: body.roomId, kind: body.action, shown: body.shown }, ownBaseUrl(request));
  if (body.action === "paid") return roomPurchaseStatus(visitor, { id: body.id, sessionId: body.sessionId }, ownBaseUrl(request));
  return openRoom(visitor, body.roomId);
}

// GET: what this visitor can watch. POST { roomId, action: "open" | "register" | "leave" }, { roomId, action: "buy" | "rent", shown } or { id, sessionId, action: "paid" }.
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
    const body = (await request.json().catch(() => null)) || {};
    const paying = body.action === "buy" || body.action === "rent";
    if (paying && !(await allowHit(visitor.sb, `watch-buy:${callerKey(request)}`, 30, 600))) return json({ error: "That's a lot at once. Wait a few minutes and try again." }, 429);
    const result = await act(visitor, body, request);
    if (result.error) return json({ error: result.error }, result.status);
    // A player and a payment page come alone. Everything else changes what the page lists.
    return json(result.player || result.url || result.status === "waiting" ? result : { ...result, ...(await listing(visitor)) });
  } catch (error) {
    console.error("[watch.open]", error);
    return json({ error: "That didn't work. Try again." }, 500);
  }
}
