import { NextResponse } from "next/server";

import { callerKey, underLimit } from "@/lib/net/public_limit";
import { ownBaseUrl } from "@/lib/net/return_url";
import { answerOffer } from "@/lib/orders/transfers";
import { getSessionMember } from "@/lib/portal/session";
import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const refuse = (error, status) => NextResponse.json({ error }, { status });

// { token, accept } from the emailed link, which needs no sign-in, or { id, accept } from the new holder's own account.
export async function POST(request) {
  const body = (await request.json().catch(() => null)) || {};
  const token = typeof body.token === "string" ? body.token : "";
  if (typeof body.accept !== "boolean" || (token ? token.length > 100 : !UUID_RE.test(String(body.id || "")))) return refuse("Invalid request.", 400);
  try {
    if (!(await underLimit(adminClient(), `transfer-answer:${callerKey(request)}`, 20, 60))) return refuse("Too many tries. Please wait a minute.", 429);
    const member = token ? null : await getSessionMember();
    if (!token && !member) return refuse("Not signed in.", 401);
    const res = await answerOffer({ token, id: body.id, member, accept: body.accept, base: ownBaseUrl(request) });
    return res.error ? refuse(res.error, res.status) : NextResponse.json(res);
  } catch (e) {
    console.error("[portal.transfer.answer]", e);
    return refuse("Something went wrong. Open the link again to see where the ticket is.", 500);
  }
}
