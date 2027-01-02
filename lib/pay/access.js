import { PayError, serializePayError } from "@geiger/pay/server";

import { pay, projectOrganization, sessionClient } from "@/lib/pay/server";

const BILLING = "events.billing.manage";

async function managesBilling(session, projectId) {
  const events = session.schema("events");
  // Gives a member who has never opened the team screen the role their organization implies.
  await events.rpc("rbac_ensure_membership", { p_project_id: projectId, p_default_role: null });
  const { data, error } = await events.rpc("rbac_allows", { p_permission: BILLING, p_project: projectId });
  if (error) throw new PayError("store_error", `Check payment permissions: ${error.message}`, { status: 500 });
  return data === true;
}

// Every call is for people who can open the project and belong to its organization. `write` also needs the billing permission;
// owner-only steps check `canManage`.
export async function withProject(projectId, work, { write = false } = {}) {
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
    const { data: allowed, error: accessError } = await session.schema("events").rpc("can_access_project", { target: projectId });
    if (accessError) throw new PayError("store_error", `Check project access: ${accessError.message}`, { status: 500 });
    if (allowed !== true) throw new PayError("forbidden", "You don't have access to this project.", { status: 403 });
    if (write && !(await managesBilling(session, projectId))) {
      throw new PayError("forbidden", "Your role can't change payment settings.", { status: 403 });
    }

    return Response.json(await work({ session, user: auth.user, organizationId }));
  } catch (error) {
    const status = Number(error?.status || error?.statusCode) || 500;
    if (status >= 500) console.error("[pay]", error);
    return Response.json({ error: serializePayError(error) }, { status: Math.min(Math.max(status, 400), 599) });
  }
}

export function requireStripe() {
  if (!pay.configured) {
    throw new PayError("stripe_unconfigured", "Stripe isn't set up for Geiger Events yet.", { status: 503 });
  }
}

// Connecting an account or choosing where money goes: the organization's owners, with a role here that manages billing.
export async function canManage(session, organizationId, projectId) {
  const { data, error } = await session.schema("pay").rpc("can_manage", { target_org: organizationId });
  if (error) throw new PayError("store_error", `Check payment permissions: ${error.message}`, { status: 500 });
  return data === true && managesBilling(session, projectId);
}

export async function requireOwner(session, organizationId, projectId, message) {
  if (!(await canManage(session, organizationId, projectId))) throw new PayError("forbidden", message, { status: 403 });
}

export async function readJson(request) {
  return request.json().catch(() => ({}));
}

// The page a provider sends an owner back to: the one they started from, on this site only.
export function ownPage(request, value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    throw new PayError("invalid_request", "Missing the page to return to.");
  }
  if (url.origin !== request.headers.get("origin")) throw new PayError("invalid_request", "You can only be returned to this site.");
  url.hash = "";
  for (const name of ["stripe", "connected", "connect_error"]) url.searchParams.delete(name);
  return url;
}
