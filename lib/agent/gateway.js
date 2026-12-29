import { must } from "../control/scope.js";
import { ApiError } from "../staff_access/errors.js";

// The AI gateway is an edge function in the same Supabase project. Only a server holding the service key is told which providers have a key.

const KEEP_MS = 60_000;
let known = null;

export const gatewayUrl = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-gateway`;
export const notSetUp = () => new ApiError("not_configured", 503, "AI isn't set up yet.");

// A database without the AI updates answers with one of these: no such function, no such table.
const ABSENT = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);
export function present(result, label) {
  if (ABSENT.has(result.error?.code)) throw notSetUp();
  return must(result, label);
}

const unavailable = () => new ApiError("service_unavailable", 503, "AI isn't available right now. Try again in a minute.");

export async function gatewayKeys({ request = fetch, now = Date.now() } = {}) {
  if (known && known.until > now) return known.keys;
  const apikey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!apikey || !process.env.NEXT_PUBLIC_SUPABASE_URL) throw notSetUp();
  const response = await request(gatewayUrl(), { headers: { apikey }, cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null);
  // Not deployed yet reads the same as no keys.
  if (!response || (!response.ok && response.status !== 404)) throw unavailable();
  const { keys } = response.ok ? await response.json().catch(() => ({})) : {};
  known = { keys: Array.isArray(keys) ? keys : [], until: now + KEEP_MS };
  return known.keys;
}

export const forgetKeys = () => {
  known = null;
};
