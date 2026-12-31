import { PayError } from "@geiger/pay/server";

import { requireStripe, withProject } from "@/lib/pay/access";
import { requireGateway } from "@/lib/pay/gateways";
import { pay } from "@/lib/pay/server";

function payoutsOf(provider) {
  if (provider === "stripe") {
    requireStripe();
    return pay.payouts;
  }
  const { payouts, label } = requireGateway(provider);
  if (!payouts) throw new PayError("not_supported", `${label} only shows payouts on its own site.`);
  return payouts;
}

// The organization's balance and payouts at one provider; `after` reads the next page. The package lets owners in only.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  return withProject(params.get("projectId"), async ({ session, organizationId }) => {
    const payouts = payoutsOf(params.get("provider") || "stripe");
    const after = params.get("after");
    return after ? payouts.list({ session, organizationId, after }) : payouts.overview({ session, organizationId });
  });
}
