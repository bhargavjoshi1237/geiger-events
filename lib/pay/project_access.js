import { PayError, serializePayError } from "@geiger/pay/server";

import { projectOrganization, sessionClient } from "@/lib/pay/server";

// Payment routes are scoped to a project whose organization the signed-in user belongs to; owner-only steps check `canManagePay`.
export async function withPayProject(projectId, label, work) {
  try {
    const session = await sessionClient();
    if (!session) throw new PayError("supabase_unconfigured", "Sign-in is unavailable right now.", { status: 503 });
    const { data: auth } = await session.auth.getUser();
    if (!auth?.user) throw new PayError("unauthorized", "Sign in to continue.", { status: 401 });

    const organizationId = await projectOrganization(projectId);
    if (!organizationId) throw new PayError("not_found", "This project isn't part of an organization.", { status: 404 });
    const { data: member, error } = await session.rpc("is_org_member", { target_org: organizationId });
    if (error) throw new PayError("store_error", `Check organization access: ${error.message}`, { status: 500 });
    if (member !== true) throw new PayError("forbidden", "You're not a member of this organization.", { status: 403 });

    return Response.json(await work({ session, user: auth.user, organizationId }));
  } catch (error) {
    const status = Number(error?.status || error?.statusCode) || 500;
    if (status >= 500) console.error(`[${label}]`, error);
    return Response.json({ error: serializePayError(error) }, { status: Math.min(Math.max(status, 400), 599) });
  }
}

export async function canManagePay(session, organizationId) {
  const { data, error } = await session.schema("pay").rpc("can_manage", { target_org: organizationId });
  if (error) throw new PayError("store_error", `Check payment permissions: ${error.message}`, { status: 500 });
  return data === true;
}
