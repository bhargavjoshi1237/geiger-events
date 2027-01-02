import { countVisit, expoVisitor, openStand } from "@/lib/conference/expo_server";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";

// POST { id }: someone opened a stand. Counted once per person per day; staff looking at their own page aren't counted.
export async function POST(request, { params }) {
  try {
    const visitor = await expoVisitor(request, (await params).id);
    if (!visitor.found || !visitor.open || visitor.staff) return json({ ok: true });
    if (!(await allowHit(visitor.sb, `expo-visit:${callerKey(request)}`, 300, 600))) return json({ ok: true });
    const stand = await openStand(visitor, (await request.json().catch(() => ({})))?.id);
    if (stand) await countVisit(visitor, stand, request);
    return json({ ok: true });
  } catch (error) {
    console.error("[expo.visit]", error);
    return json({ ok: false }, 500);
  }
}
