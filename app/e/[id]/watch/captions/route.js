import { rows } from "@/lib/conference/db";
import { openRoom, watchVisitor } from "@/lib/live/watch_server";
import { UUID } from "@/lib/messaging/guard";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

// GET ?id=<captions>: the captions of a film this visitor may watch, as WebVTT for the player.
export async function GET(request, { params }) {
  try {
    const id = new URL(request.url).searchParams.get("id") || "";
    const visitor = await watchVisitor(request, (await params).id);
    if (!UUID.test(id) || !visitor.found || !visitor.open) return json({ error: "Not found." }, 404);
    if (!(await allowHit(visitor.sb, `watch-captions:${callerKey(request)}`, 300, 600))) return json({ error: "Too many requests." }, 429);
    const [found] = await rows(visitor.sb.from("recording_captions").select("vtt,recording_id").eq("id", id).eq("project_id", visitor.event.project_id).eq("status", "ready").eq("shown", true), "captions");
    if (!found || (await openRoom(visitor, found.recording_id)).error) return json({ error: "Not found." }, 404);
    return new Response(found.vtt, { headers: { "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    console.error("[watch.captions]", error);
    return json({ error: "Couldn't load the captions." }, 500);
  }
}
