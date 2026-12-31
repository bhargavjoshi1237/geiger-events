import { ACCOUNT_STATUS, normalizeCardRules } from "@geiger/pay";

import { isPlaygroundActive } from "@/lib/playground/mode";

const ENDPOINT = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/pay`;
const PLAYGROUND_ERROR = { error: { code: "playground", message: "Payments can't be changed in the playground." } };

async function send(method, { path = "account", query, body } = {}) {
  try {
    const url = `${ENDPOINT}/${path}`;
    const response = await fetch(query ? `${url}?${new URLSearchParams(query)}` : url, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return { error: payload?.error ?? { code: "request_failed", message: "Couldn't reach payment settings." } };
    }
    return payload;
  } catch {
    return { error: { code: "network_error", message: "Connection failed. Try again." } };
  }
}

// `{ account, canManage, stripeConfigured, demoMode, demoAvailable }` for the project; `refresh` re-reads Stripe first.
export async function getPaymentSettings(projectId, { refresh = false } = {}) {
  if (isPlaygroundActive()) {
    return {
      account: { status: ACCOUNT_STATUS.NOT_CONNECTED },
      canManage: true,
      stripeConfigured: true,
      demoMode: true,
      demoAvailable: true,
    };
  }
  return send("GET", { query: { projectId, ...(refresh ? { refresh: "1" } : {}) } });
}

// Returns `{ url }` for Stripe-hosted onboarding, which comes back to the current page.
export async function connectStripe(projectId, { country }) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("POST", { body: { projectId, country, returnUrl: window.location.href } });
}

export async function refreshStripe(projectId) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  const result = await send("PATCH", { body: { projectId } });
  return result.error ? result : result.account;
}

export async function disconnectStripe(projectId) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  const result = await send("DELETE", { body: { projectId } });
  return result.error ? result : result.account;
}

export async function setDemoMode(projectId, demoMode) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("PUT", { body: { projectId, demoMode } });
}

// `{ methods, canManage }`: how buyers can pay on the organization's Stripe account.
export async function getPaymentMethods(projectId) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("GET", { path: "methods", query: { projectId } });
}

export async function setPaymentMethod(projectId, method, on) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("PATCH", { path: "methods", body: { projectId, changes: { [method]: on } } });
}

// `{ rules, eventRules, canManage }`; eventRules is null while the event follows its project.
export async function getCardRules(projectId, eventId = null) {
  if (isPlaygroundActive()) return { rules: normalizeCardRules(null), eventRules: null, canManage: true };
  return send("GET", { path: "card-rules", query: { projectId, ...(eventId ? { eventId } : {}) } });
}

export async function saveCardRules(projectId, rules, eventId = null) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("PUT", { path: "card-rules", body: { projectId, rules, ...(eventId ? { eventId } : {}) } });
}

// The balance, schedule and newest payouts, or just the next page of payouts with `after`.
export async function getPayouts(projectId, after = null) {
  if (isPlaygroundActive()) return { error: { code: "account_not_connected" } };
  return send("GET", { path: "payouts", query: { projectId, ...(after ? { after } : {}) } });
}
