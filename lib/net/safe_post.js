import { lookup } from "node:dns/promises";

import { signatureHeader } from "@/lib/api_webhooks/crypto";
import { checkWebhookUrl, isPrivateAddress } from "@/lib/api_webhooks/url";

const TIMEOUT_MS = 10_000;

// Sends JSON to an address a customer typed: public https only, signed, no redirects, short timeout, answer never read.
export async function safePost(url, payload, { secret, method = "POST", headers = {}, resolve = lookup, fetcher = fetch } = {}) {
  const target = checkWebhookUrl(url);
  if (!target.ok) return { ok: false, permanent: true, error: target.error };
  const host = new URL(target.value).hostname.replace(/^\[|\]$/g, "");
  try {
    const answers = await resolve(host, { all: true, verbatim: true });
    if (!answers.length || answers.some((a) => isPrivateAddress(a.address))) return { ok: false, permanent: true, error: "That address points at a private network, which can't be reached." };
  } catch {
    return { ok: false, error: "Couldn't find that address." };
  }
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000);
  try {
    const res = await fetcher(target.value, {
      method,
      headers: { "Content-Type": "application/json", "User-Agent": "GeigerEvents-Workflows/1.0", "Geiger-Signature": signatureHeader(secret, timestamp, body), ...headers },
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    res.body?.cancel().catch(() => {});
    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, permanent: res.status < 500 && res.status !== 429 && res.status !== 408, error: res.status >= 300 && res.status < 400 ? "It redirected, and webhooks don't follow redirects." : `It answered HTTP ${res.status}.` };
  } catch (e) {
    return { ok: false, error: e?.name === "TimeoutError" ? "It didn't answer within 10 seconds." : "Couldn't connect to it." };
  }
}
