import { touchPresence } from "@/lib/live/presence";
import { openRoom, watchVisitor } from "@/lib/live/watch_server";
import { UUID } from "@/lib/messaging/guard";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

// POST { roomId, sessionKey, seconds }: someone still has a room open. Counts viewers; staff looking at their own room don't count.
export async function POST(request, { params }) {
  try {
    const body = await request.json().catch(() => ({}));
    if (!UUID.test(String(body?.roomId || "")) || !UUID.test(String(body?.sessionKey || ""))) return json({ ok: false }, 400);
    const visitor = await watchVisitor(request, (await params).id);
    if (!visitor.found || !visitor.open || visitor.staff) return json({ ok: true });
    if (!(await allowHit(visitor.sb, `watch-beat:${callerKey(request)}`, 3000, 600))) return json({ ok: true });
    const room = await openRoom(visitor, body.roomId);
    if (room.error) return json({ ok: false }, room.status);
    return json({ ok: await touchPresence({ roomId: body.roomId, sessionKey: body.sessionKey, seconds: Math.min(60, Number(body.seconds) || 0) }) });
  } catch (error) {
    console.error("[watch.beat]", error);
    return json({ ok: false }, 500);
  }
}
