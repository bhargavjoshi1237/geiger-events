import { toMinorUnits } from "@geiger/pay";

// Paid changes on an order, for sharing out a refund: [{ id, intent, amount, refunded, channel, currency }], amounts in the smallest unit.
export async function paidSeatChanges(db, orderId) {
  const { data, error } = await db.from("seat_changes").select("id, intent_id, amount, refunded, currency, channel, stripe_account").eq("order_id", orderId).eq("status", "Done").not("intent_id", "is", null).order("decided_at");
  // Before the table exists nobody can have paid for a change.
  if (error?.code === "42P01" || error?.code === "PGRST205") return [];
  if (error) throw new Error(`Load seat changes: ${error.message}`);
  return data.map((r) => ({ id: r.id, intent: r.intent_id, paid: toMinorUnits(Number(r.amount), r.currency), refunded: Number(r.refunded), currency: r.currency, channel: { kind: r.channel, stripeAccount: r.stripe_account } }));
}
