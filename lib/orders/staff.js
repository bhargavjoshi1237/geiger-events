import { NextResponse } from "next/server";

import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { UUID_RE, userClient } from "@/lib/sourcing/server";
import { authorizeEventAction, authorizeProjectAction } from "@/lib/staff_access/access";
import { ApiError } from "@/lib/staff_access/errors";

const refuse = (error, status) => NextResponse.json({ ok: false, error }, { status });

// Runs a staff action on one row: the row is read as the signed-in person, then their right to do it there is checked (refunding, unless `capability` names another).
export async function staffAction(request, { table, columns = "id, event_id, project_id", label, capability = "refund" }, act) {
  const body = await request.json().catch(() => null);
  if (!UUID_RE.test(String(body?.id || ""))) return refuse("Invalid request.", 400);
  try {
    const session = await userClient(request);
    if (!session) return refuse("Sign in to continue.", 401);
    const { data: row, error } = await session.sb.from(table).select(columns).eq("id", body.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return refuse("This entry wasn't found.", 404);
    await session.sb.rpc("rbac_ensure_membership", { p_project_id: row.project_id, p_default_role: null });
    const principal = { kind: "staff", id: session.user.id };
    if (row.event_id) await authorizeEventAction(principal, row.event_id, CONTROL_CAPABILITIES[capability]);
    else await authorizeProjectAction(principal, row.project_id, CONTROL_CAPABILITIES[capability]);
    const result = await act({ row, body, actor: session.user.email || "" });
    return result.error ? refuse(result.error, result.status || 400) : NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiError) return refuse(error.message, error.status);
    console.error(`[${label}]`, error);
    return refuse("Something went wrong. Please try again.", 500);
  }
}
