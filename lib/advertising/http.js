const TIMEOUT_MS = 20_000;

// One call to an ad platform: { ok, data } or { ok: false, error, auth }. The addresses are fixed ones, never typed by a customer.
export async function callAds(url, { method = "GET", headers = {}, body, fetcher = fetch, explain }) {
  try {
    const res = await fetcher(url, { method, headers, body, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const data = await res.json().catch(() => null);
    if (res.ok && data) return { ok: true, data };
    return { ok: false, auth: res.status === 401, busy: res.status === 429 || res.status >= 500, error: String(explain?.(data, res.status) || `It answered HTTP ${res.status}.`).slice(0, 300) };
  } catch (e) {
    return { ok: false, busy: true, error: e?.name === "TimeoutError" ? "It didn't answer in time." : "Couldn't connect to it." };
  }
}
