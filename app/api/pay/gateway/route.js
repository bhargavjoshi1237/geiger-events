import { cookies } from "next/headers";

import { ownPage, readJson, requireOwner, withProject } from "@/lib/pay/access";
import { connectCookie } from "@/lib/pay/connect_cookie";
import { requireGateway } from "@/lib/pay/gateways";
import { payUrl } from "@/lib/pay/urls";
import { releaseHoldsThrough } from "@/lib/waitlist/serve";

// An organization's Square or PayPal account; `provider` in the body says which. The package lets owners in only.

const WRITE = { write: true };

// `{ url }` to sign in at the provider, which comes back to /api/pay/callback/<provider>.
export async function POST(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ session, user, organizationId }) => {
    const gateway = requireGateway(body.provider);
    const { data: org } = await session.from("organizations").select("name").eq("id", organizationId).maybeSingle();
    const { url, state } = await gateway.accounts.start({
      session,
      organizationId,
      redirectUri: payUrl(request, `callback/${body.provider}`),
      returnUrl: ownPage(request, body.returnUrl).toString(),
      displayName: org?.name || undefined,
      context: { projectId: body.projectId, organizationId, userId: user.id },
    });
    if (state) (await cookies()).set(connectCookie(state));
    return { url };
  }, WRITE);
}

export async function PATCH(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ organizationId }) => ({ account: await requireGateway(body.provider).accounts.refresh(organizationId) }), WRITE);
}

export async function DELETE(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ session, organizationId }) => {
    const { accounts, label } = requireGateway(body.provider);
    await requireOwner(session, organizationId, body.projectId, `Only organization owners can disconnect ${label}.`);
    await releaseHoldsThrough(organizationId, body.provider).catch((error) => console.error("[pay.disconnect] held cards", error?.message));
    return { account: await accounts.disconnect({ session, organizationId }) };
  }, WRITE);
}
