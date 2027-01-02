import { canManage, readJson, requireStripe, withProject } from "@/lib/pay/access";
import { pay } from "@/lib/pay/server";

// The ways buyers can pay, as they are set on the organization's own Stripe account.
export async function GET(request) {
  const projectId = new URL(request.url).searchParams.get("projectId");
  return withProject(projectId, async ({ session, organizationId }) => {
    requireStripe();
    const [{ methods }, manage] = await Promise.all([pay.methods.list(organizationId), canManage(session, organizationId, projectId)]);
    return { methods, canManage: manage };
  });
}

// `pay.methods.update` checks for the organization owner itself.
export async function PATCH(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ session, organizationId }) => {
    requireStripe();
    const { methods } = await pay.methods.update({ session, organizationId, changes: body.changes });
    return { methods };
  }, { write: true });
}
