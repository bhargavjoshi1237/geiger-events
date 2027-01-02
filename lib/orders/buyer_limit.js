import { emailPattern } from "@/lib/portal/email_pattern";
import { adminClient } from "@/lib/supabase/admin";

// The most tickets one person may hold for an event, from its anti-scalping rule. 0 means no limit.
export const maxPerBuyer = (event) => Math.max(0, Math.floor(Number(event?.resaleRule?.maxPerBuyer) || 0));

const isOpen = (o) => !o.cancelled_at && !["cancelled", "refunded"].includes(o.status) && !(Number(o.total) > 0 && Number(o.refunded_total) >= Number(o.total));

export function limitMessage(limit, held) {
  const tickets = (n) => `${n} ${n === 1 ? "ticket" : "tickets"}`;
  return held > 0
    ? `Each person can have up to ${tickets(limit)} for this event, and you already have ${held}.`
    : `Each person can have up to ${tickets(limit)} for this event.`;
}

// Why this order would take the buyer over the event's limit, or "". Counts what they bought for themselves and for a group.
export async function buyerLimitProblem(event, { email, qty }) {
  const limit = maxPerBuyer(event);
  if (!limit) return "";
  if (!email) return "This event limits tickets per person, so we need your email first. Please use the normal checkout.";
  if (qty > limit) return limitMessage(limit, 0);
  const columns = "id, quantity, status, cancelled_at, total, refunded_total";
  const orders = () => adminClient().from("event_orders").select(columns).eq("event_id", event.id).limit(1000);
  const [own, group] = await Promise.all([
    orders().ilike("buyer_email", emailPattern(email)),
    orders().ilike("metadata->group->>organizer", emailPattern(email)),
  ]);
  if (own.error || group.error) throw new Error((own.error || group.error).message);
  const rows = new Map([...own.data, ...group.data].map((o) => [o.id, o]));
  const held = [...rows.values()].filter(isOpen).reduce((sum, o) => sum + (Number(o.quantity) || 1), 0);
  return held + qty > limit ? limitMessage(limit, held) : "";
}
