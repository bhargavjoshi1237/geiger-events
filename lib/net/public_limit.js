import { callerKey } from "@/lib/messaging/public";

// Counts one public request against a limit. Unlike allowHit, it refuses when the counter can't be read: used where guessing must stop.
export async function underLimit(sb, key, limit, seconds) {
  const { data, error } = await sb.rpc("allow_public_hit", { p_key: key, p_limit: limit, p_window_seconds: seconds });
  if (error) console.error("[public.limit]", error.message);
  return !error && data === true;
}

export { callerKey };
