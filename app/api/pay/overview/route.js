import { ACCOUNT_STATUS } from "@geiger/pay";
import { PayError } from "@geiger/pay/server";

import { balanceView, methodsView, payoutView, scheduleText } from "@/lib/pay/overview";
import { canManagePay, withPayProject } from "@/lib/pay/project_access";
import { getDemoMode, pay } from "@/lib/pay/server";

const ready = (account) => account.status === ACCOUNT_STATUS.ACTIVE;

async function payouts({ stripe, options, account }) {
  const [balance, list, details] = await Promise.all([
    stripe.balance.retrieve({}, options),
    stripe.payouts.list({ limit: 25, expand: ["data.destination"] }, options),
    stripe.accounts.retrieve(account.stripe_account_id),
  ]);
  return { balance: balanceView(balance), payouts: list.data.map(payoutView), schedule: scheduleText(details.settings?.payouts?.schedule) };
}

const methods = async ({ stripe, options }) => ({ methods: methodsView((await stripe.paymentMethodConfigurations.list({ limit: 100 }, options)).data) });

// GET ?projectId&view=payouts|methods: what Stripe holds for the organisation's connected account. Money is for the people who manage it.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const projectId = params.get("projectId");
  const view = params.get("view") === "payouts" ? "payouts" : "methods";
  return withPayProject(projectId, "pay/overview", async ({ session, organizationId }) => {
    const account = pay.configured ? await pay.accounts.summary(organizationId) : { status: ACCOUNT_STATUS.NOT_CONNECTED };
    const canManage = await canManagePay(session, organizationId, projectId);
    const base = { status: account.status, ready: ready(account), canManage, demoMode: await getDemoMode(projectId) };
    if (!base.ready || (view === "payouts" && !canManage)) return base;
    const connected = await pay.stripeFor(organizationId);
    try {
      return { ...base, ...(await (view === "payouts" ? payouts : methods)(connected)) };
    } catch (error) {
      console.error("[pay/overview]", view, error?.message);
      throw new PayError("stripe_unavailable", "Stripe didn't answer. Try again in a minute.", { status: 502 });
    }
  });
}
