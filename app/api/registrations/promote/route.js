import { NextResponse } from "next/server";

import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { UUID_RE, userClient } from "@/lib/sourcing/server";
import { authorizeEventAction } from "@/lib/staff_access/access";
import { ApiError } from "@/lib/staff_access/errors";
import { promoteGuest } from "@/lib/waitlist/serve";

const fail = (error, status) => NextResponse.json({ ok: false, error }, { status });

// POST { registrationId }: gives someone on the waiting list their place. Answers { outcome }, see promoteGuest.
export async function POST(request) {
  const { registrationId } = (await request.json().catch(() => null)) || {};
  if (!UUID_RE.test(String(registrationId || ""))) return fail("Invalid request.", 400);
  try {
    const session = await userClient(request);
    if (!session) return fail("Sign in to continue.", 401);
    const { data: guest, error } = await session.sb.from("registrations").select("event_id,project_id").eq("id", registrationId).is("deleted_at", null).maybeSingle();
    if (error) throw new Error(error.message);
    if (!guest) return fail("Guest not found.", 404);

    // Gives a member who has never opened the team screen the role their organization implies.
    await session.sb.rpc("rbac_ensure_membership", { p_project_id: guest.project_id, p_default_role: null });
    await authorizeEventAction({ kind: "staff", id: session.user.id }, guest.event_id, CONTROL_CAPABILITIES.edit);
    return NextResponse.json({ ok: true, outcome: await promoteGuest(registrationId) });
  } catch (error) {
    if (error instanceof ApiError) return fail(error.message, error.status);
    console.error("[registrations.promote]", error);
    return fail("Something went wrong. Check the guest before trying again.", 500);
  }
}
