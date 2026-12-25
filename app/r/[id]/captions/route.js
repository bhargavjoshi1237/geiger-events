import { publicCaptions } from "@/lib/live/public_recording";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

// GET ?id=<captions>: the captions of a publicly shared recording.
export async function GET(request, { params }) {
  try {
    const sb = adminClient();
    if (!sb || !(await allowHit(sb, `recording-captions:${callerKey(request)}`, 300, 600))) return json({ error: "Too many requests." }, 429);
    const vtt = await publicCaptions((await params).id, new URL(request.url).searchParams.get("id"));
    if (!vtt) return json({ error: "Not found." }, 404);
    return new Response(vtt, { headers: { "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  } catch (error) {
    console.error("[r.captions]", error);
    return json({ error: "Couldn't load the captions." }, 500);
  }
}
