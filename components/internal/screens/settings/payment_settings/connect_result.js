import { ACCOUNT_STATUS, providerInfo } from "@geiger/pay";

const PROBLEMS = {
  denied: (label) => `${label} wasn't connected.`,
  forbidden: (label) => `Only organization owners can connect ${label}.`,
  invalid_state: (label) => `That ${label} link has expired, or was started by someone else. Connect again.`,
  account_mismatch: (label) => `${label} sent back a different account. Connect again.`,
};

// What to tell an owner who comes back from Square or PayPal: { ok, message }.
export function connectResult({ provider, problem }, account) {
  const label = providerInfo(provider)?.label || "The account";
  if (problem) return { ok: false, message: Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem](label) : `Couldn't connect ${label}. Please try again.` };
  if (account?.status === ACCOUNT_STATUS.ACTIVE) return { ok: true, message: `${label} is connected.` };
  return { ok: true, message: account?.notice || `${label} is connected, but it can't take payments yet.` };
}
