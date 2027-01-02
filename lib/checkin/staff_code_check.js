import { callerKey, limitReached, underLimit } from "@/lib/net/public_limit";

const WRONG = 30;
const WINDOW = 600;

// The role behind a staff code: { role } with null for a wrong code, or { busy: true } once this network has typed too many wrong ones.
export async function checkStaffCode(sb, request, { eventId, code, type = null }) {
  const key = `staff-code:${eventId}:${callerKey(request)}`;
  if (await limitReached(sb, key, WRONG, WINDOW)) return { busy: true };
  const { data: role, error } = await sb.rpc("checkin_validate_code", { p_event: eventId, p_code: String(code).slice(0, 64), p_type: type });
  if (error) throw new Error(`checkin_validate_code: ${error.message}`);
  if (!role) await underLimit(sb, key, WRONG, WINDOW);
  return { role: role || null };
}
