import { requireStripe, withProject } from "@/lib/pay/access";
import { pay } from "@/lib/pay/server";

// The organization's Stripe balance and payouts; `after` reads the next page. The package lets owners in only.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  return withProject(params.get("projectId"), async ({ session, organizationId }) => {
    requireStripe();
    const after = params.get("after");
    return after
      ? pay.payouts.list({ session, organizationId, after })
      : pay.payouts.overview({ session, organizationId });
  });
}
