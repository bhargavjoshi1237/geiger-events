import { NextResponse } from "next/server";

import { STEP_MS, liveCodes, stepAt } from "@/lib/checkin/live_code";
import { liveCodeKey } from "@/lib/checkin/live_code_server";
import { getQrTicketsConfig } from "@/lib/passes/ticket_qr_settings";
import { getMemberOrder } from "@/lib/portal/reads";
import { getSessionMember } from "@/lib/portal/session";
import { adminClient } from "@/lib/supabase/admin";

// An hour of codes, so the ticket keeps working in a queue without signal.
const COUNT = 120;
const answer = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

// The refreshing codes of the signed-in buyer's own ticket: `codes[i]` belongs to step `first + i`, counted from the server's `now`.
export async function GET(_request, { params }) {
  const member = await getSessionMember();
  if (!member) return answer({ error: "Not signed in." }, 401);
  const { id } = await params;
  const order = await getMemberOrder(member.email, id);
  if (!order) return answer({ error: "Not found." }, 404);
  try {
    const [key, look] = await Promise.all([liveCodeKey(adminClient(), order.eventId), getQrTicketsConfig(order.projectId)]);
    if (!key) return answer({ live: false });
    const now = Date.now();
    const first = stepAt(now);
    return answer({ live: true, now, first, stepMs: STEP_MS, codes: await liveCodes(key, order.id, first, COUNT), look });
  } catch (e) {
    console.error("[portal.codes]", e);
    return answer({ error: "Couldn't load your ticket code." }, 503);
  }
}
