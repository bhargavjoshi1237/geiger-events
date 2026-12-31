import { NextResponse } from "next/server";

import { ownReturnUrl } from "@/lib/net/return_url";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";
import { waitlistAction, waitlistView } from "@/lib/waitlist/guest";
import { findByToken } from "@/lib/waitlist/store";

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// The token in the guest's private link is all it takes to see and change their own place.
async function withEntry(params, label, work) {
  if (!adminClient()) return reply({ ok: false, error: "The waitlist isn't available right now." }, 503);
  try {
    const { token } = await params;
    const entry = await findByToken(token);
    const event = entry && (await getEvent(entry.event_id, { client: adminClient() }));
    if (!event) return reply({ ok: false, missing: true, error: "We couldn't find this place on the waitlist." }, 404);
    return await work(entry, event);
  } catch (error) {
    console.error(`[waitlist.${label}]`, error);
    return reply({ ok: false, error: "Something went wrong. Please refresh the page and try again." }, 502);
  }
}

export const GET = (request, { params }) => withEntry(params, "view", async (entry, event) => reply(waitlistView(entry, event)));

// POST { action: "hold" | "release" | "claim" | "leave", returnUrl, inPage }
export const POST = (request, { params }) =>
  withEntry(params, "action", async (entry, event) => {
    const body = (await request.json().catch(() => null)) || {};
    const returnUrl = ownReturnUrl(request, body.returnUrl);
    if (!returnUrl) return reply({ ok: false, error: "Invalid request." }, 400);
    const result = await waitlistAction(entry, event, { action: body.action, returnUrl, inPage: body.inPage === true });
    return reply(result.body, result.status);
  });
