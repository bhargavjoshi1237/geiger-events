import { callerKey } from "@/lib/messaging/public";

// Counts one public request against a limit. Unlike allowHit, it refuses when the counter can't be read: used where guessing must stop.
export async function underLimit(sb, key, limit, seconds) {
  const { data, error } = await sb.rpc("allow_public_hit", { p_key: key, p_limit: limit, p_window_seconds: seconds });
  if (error) console.error("[public.limit]", error.message);
  return !error && data === true;
}

// Whether a limit is used up already, without counting this request. Also true when that can't be read.
export async function limitReached(sb, key, limit, seconds) {
  const { data, error } = await sb.from("public_rate_limits").select("hits,window_start").eq("key", key).maybeSingle();
  if (error) console.error("[public.limit]", error.message);
  return Boolean(error) || (Boolean(data) && data.hits >= limit && Date.parse(data.window_start) > Date.now() - seconds * 1000);
}

// For things people may get wrong, like a password: `tries` are [key, limit, seconds], and only wrong tries count.
export const triesUsedUp = async (sb, tries) => (await Promise.all(tries.map((t) => limitReached(sb, ...t)))).some(Boolean);
export const countWrongTry = (sb, tries) => Promise.all(tries.map((t) => underLimit(sb, ...t)));

export { callerKey };
