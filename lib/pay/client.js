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

const NO_GATEWAYS = { square: { configured: false }, paypal: { configured: false } };

// `{ account, gateways: { square, paypal }, cardProvider, paypal, demoMode, canManage, stripeConfigured, demoAvailable }` for the
// project. `account` is the Stripe one, each gateway is `{ configured, account }`; `refresh` asks the providers again first.
export async function getPaymentSettings(projectId, { refresh = false } = {}) {
  if (isPlaygroundActive()) {
    return {
      account: { status: ACCOUNT_STATUS.NOT_CONNECTED },
      gateways: NO_GATEWAYS,
      cardProvider: "stripe",
      paypal: false,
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

// Changes any of demoMode, cardProvider ("stripe" | "square") and paypal; resolves to all three.
export async function setPaymentOptions(projectId, changes) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("PUT", { body: { projectId, ...changes } });
}

// Returns `{ url }` to sign in at Square or PayPal, which comes back to the current page.
export async function connectGateway(projectId, provider) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("POST", { path: "gateway", body: { projectId, provider, returnUrl: window.location.href } });
}

export async function refreshGateway(projectId, provider) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  const result = await send("PATCH", { path: "gateway", body: { projectId, provider } });
  return result.error ? result : result.account;
}

export async function disconnectGateway(projectId, provider) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  const result = await send("DELETE", { path: "gateway", body: { projectId, provider } });
  return result.error ? result : result.account;
}

const methodsPath = (provider) => (provider === "stripe" ? "methods" : "gateway/settings");

// `{ methods }`: how buyers can pay on the organization's account; Square adds `locations` and `locationId`.
export async function getPaymentMethods(projectId, provider = "stripe") {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("GET", { path: methodsPath(provider), query: { projectId, provider } });
}

// `changes` maps a method to true or false, and may hold Square's `locationId`.
export async function changePaymentMethods(projectId, provider, changes) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("PATCH", { path: methodsPath(provider), body: { projectId, provider, changes } });
}

// `{ rules, eventRules, cardProvider, canManage }`; eventRules is null while the event follows its project.
export async function getCardRules(projectId, eventId = null) {
  if (isPlaygroundActive()) return { rules: normalizeCardRules(null), eventRules: null, cardProvider: "stripe", canManage: true };
  return send("GET", { path: "card-rules", query: { projectId, ...(eventId ? { eventId } : {}) } });
}

export async function saveCardRules(projectId, rules, eventId = null) {
  if (isPlaygroundActive()) return PLAYGROUND_ERROR;
  return send("PUT", { path: "card-rules", body: { projectId, rules, ...(eventId ? { eventId } : {}) } });
}

// The balance, schedule and newest payouts at Stripe or Square, or just the next page of payouts with `after`.
export async function getPayouts(projectId, provider = "stripe", after = null) {
  if (isPlaygroundActive()) return { error: { code: "account_not_connected" } };
  return send("GET", { path: "payouts", query: { projectId, provider, ...(after ? { after } : {}) } });
}
