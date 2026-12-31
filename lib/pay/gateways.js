import { ACCOUNT_STATUS } from "@geiger/pay";
import { PayError } from "@geiger/pay/server";

import { gatewayNames, isGateway } from "@/lib/pay/gateway_names";
import { pay, projectPayments, saveProjectPayments, sessionClient } from "@/lib/pay/server";
import { payUrl } from "@/lib/pay/urls";

// An organization's Square and PayPal accounts: connecting them, and how they stand.

export function requireGateway(provider) {
  if (!isGateway(provider)) throw new PayError("invalid_request", "Unknown payment provider.");
  const gateway = pay.gateway(provider);
  if (!gateway.configured) throw new PayError("provider_unconfigured", `${gateway.label} isn't set up for Geiger Events yet.`, { status: 503 });
  return gateway;
}

const UNFINISHED = new Set([ACCOUNT_STATUS.ACTION_REQUIRED, ACCOUNT_STATUS.PENDING]);
const RESYNC_AFTER_MS = 60_000;

// Providers review accounts after they're connected; an unfinished one is looked at again at most once a minute.
export function isStale(account) {
  if (!UNFINISHED.has(account.status)) return false;
  return !account.syncedAt || Date.now() - new Date(account.syncedAt).getTime() > RESYNC_AFTER_MS;
}

// { square, paypal }, each { configured, account }. `refresh` asks the providers again first.
export async function gatewaySummaries(organizationId, { refresh = false } = {}) {
  const entries = gatewayNames().map(async (name) => {
    const gateway = pay.gateway(name);
    if (!gateway.configured) return [name, { configured: false }];
    let account = await gateway.accounts.summary(organizationId);
    if (account.id && (refresh || isStale(account))) {
      account = await gateway.accounts.refresh(organizationId).catch((error) => {
        console.error(`[pay.${name}] refresh`, error?.message);
        return account;
      });
    }
    return [name, { configured: true, account }];
  });
  return Object.fromEntries(await Promise.all(entries));
}

// The project an account was connected from starts using it: PayPal at once, Square only while Stripe can't take its cards.
async function startUsing(provider, { projectId, userId, organizationId }) {
  if (provider === "paypal") return saveProjectPayments(projectId, { paypal: true }, userId);
  if ((await projectPayments(projectId)).cardProvider === provider) return null;
  const stripe = pay.configured ? await pay.accounts.summary(organizationId) : null;
  return stripe?.status === ACCOUNT_STATUS.ACTIVE ? null : saveProjectPayments(projectId, { cardProvider: provider }, userId);
}

// Finishes a sign-in at Square or PayPal. Resolves to the page to go back to, or null when the link wasn't one of ours.
// `state` is ours, for a provider that doesn't carry it in the return address.
export async function finishConnect(request, provider, { state = null } = {}) {
  if (!isGateway(provider)) return null;
  const params = Object.fromEntries(new URL(request.url).searchParams);
  if (state && !params.state) params.state = state;
  const back = (returnUrl, problem = "") => {
    const url = new URL(returnUrl);
    url.searchParams.set("connected", provider);
    if (problem) url.searchParams.set("connect_error", problem);
    return url.toString();
  };

  let result;
  try {
    const session = await sessionClient();
    result = await requireGateway(provider).accounts.finish({ session, params, redirectUri: payUrl(request, `callback/${provider}`) });
  } catch (error) {
    console.error(`[pay.${provider}] connect`, error?.code, error?.message);
    return error?.returnUrl ? back(error.returnUrl, /^[a-z_]+$/.test(error.code || "") ? error.code : "failed") : null;
  }
  if (result.denied) return back(result.returnUrl, "denied");
  // The account is connected either way; its owner can still switch it on from the page.
  await (async () => startUsing(provider, result.context))().catch((error) => console.error(`[pay.${provider}] first use`, error?.message));
  return back(result.returnUrl);
}
