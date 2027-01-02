import { liveCodeProblem } from "./live_code.js";
import { scanQuery } from "./scan.js";

// Server-only. An event's key for refreshing ticket codes, or null while they are off.
export async function liveCodeKey(sb, eventId) {
  const { data, error } = await sb.rpc("live_code_key", { p_event: eventId });
  if (error) throw new Error(`Live code key: ${error.message}`);
  return data || null;
}

// Why a scan can't open the entrance ("copy", "expired", "fake"), or null. Typed ticket numbers and RSVPs have no refreshing code.
export async function scanProblem(sb, { eventId, orderId, text, now = Date.now() }) {
  if (!orderId || !scanQuery(text).id) return null;
  const key = await liveCodeKey(sb, eventId);
  return key ? liveCodeProblem(key, text, orderId, now) : null;
}
