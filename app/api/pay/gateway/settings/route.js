import { readJson, withProject } from "@/lib/pay/access";
import { requireGateway } from "@/lib/pay/gateways";

// The ways buyers can pay at Square or PayPal, and Square's location: `{ methods, locations?, locationId? }`.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  return withProject(params.get("projectId"), ({ organizationId }) => requireGateway(params.get("provider")).settings.read(organizationId));
}

// `changes` maps a method to true or false, and may hold `locationId`. The package lets owners in only.
export async function PATCH(request) {
  const body = await readJson(request);
  return withProject(body.projectId, ({ session, organizationId }) =>
    requireGateway(body.provider).settings.update({ session, organizationId, changes: body.changes || {} }), { write: true });
}
