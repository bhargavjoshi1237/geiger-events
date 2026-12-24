import { authorizeProjectAction } from "@/lib/staff_access/access";
import { ApiError } from "@/lib/staff_access/errors";
import { resolveStaffPrincipal } from "@/lib/staff_access/identity";
import { adminClient } from "@/lib/supabase/admin";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requireUuid(value, what = "id") {
  if (!UUID.test(String(value || ""))) throw new ApiError("invalid_request", 400, `That ${what} isn't valid.`);
  return value;
}

export const readJson = (request) => request.json().catch(() => ({}));

const FRIENDLY = { 401: "Sign in to continue.", 403: "You don't have permission to do that in this project.", 404: "That project wasn't found." };

// Runs a dashboard route for a signed-in member who may do `permission` in the project. `projectId` may be a function that looks it up from
// the record itself, so a project id in the request is never trusted on its own.
export async function withStaff(request, projectId, permission, work) {
  try {
    const principal = await resolveStaffPrincipal(request);
    const sb = adminClient();
    if (!sb) throw new ApiError("unavailable", 503, "This needs SUPABASE_SERVICE_ROLE_KEY on the server.");
    const id = typeof projectId === "function" ? await projectId(sb) : projectId;
    requireUuid(id, "project");
    await authorizeProjectAction(principal, id, permission);
    const result = await work({ sb, projectId: id, userId: principal.id });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status >= 500) console.error("[messaging.route]", error);
    const message = error instanceof ApiError ? (error.code === "forbidden" ? FRIENDLY[403] : error.message) : FRIENDLY[status] || "Something went wrong. Please try again.";
    return Response.json({ error: { code: error?.code || "internal_error", message } }, { status: Math.min(Math.max(status, 400), 599), headers: { "Cache-Control": "no-store" } });
  }
}

export async function loadOwned(sb, table, id, notFound) {
  requireUuid(id);
  const { data, error } = await sb.from(table).select("*").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`${table}: ${error.message}`);
  if (!data?.project_id) throw new ApiError("not_found", 404, notFound);
  return data;
}

export async function staffEmail(sb, userId) {
  const { data } = await sb.auth.admin.getUserById(userId);
  return String(data?.user?.email || "").toLowerCase();
}
