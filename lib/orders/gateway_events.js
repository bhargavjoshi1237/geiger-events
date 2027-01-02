import { fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { ordersOfPayment, shareRefund } from "@/lib/orders/stripe_events";
import { adminClient } from "@/lib/supabase/admin";

// Things that happen to a payment at Square or PayPal after the sale: refunds made there, and disputes. Safe to receive twice.
// `payment` is our own record of it, and its id is what the order was booked under.

async function orderOf(payment) {
  const { data, error } = await adminClient()
    .from("event_orders")
    .select("id, event_id, project_id, total, refunded_total, metadata")
    .eq("stripe_session_id", payment.id)
    .maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  return data;
}

// A refund made at the provider is recorded on the order too. The ones Geiger sends carry the order's id and are recorded where they're sent.
export async function recordGatewayRefund(payment, { refund = null, provider }) {
  if (refund && payment.details?.refunds?.find((item) => item.id === refund.id)?.tag) return 0;
  const order = await orderOf(payment);
  if (!order) return 0;
  const db = adminClient();
  const orders = await ordersOfPayment(order);
  const saved = await db.from("order_refunds").select("amount").in("order_id", orders.map((o) => o.id)).eq("method", "original");
  if (saved.error) throw new Error(`Load refunds: ${saved.error.message}`);
  // The provider says how much has gone back in all, so what isn't on the order yet was refunded there.
  const rate = Number(order.metadata?.charge?.rate) || 1;
  const returned = Number(payment.amount_refunded) || 0;
  const known = saved.data.reduce((sum, r) => sum + toMinorUnits(Number(r.amount) * rate, payment.currency), 0);
  // A converted refund can be off by one of the smallest unit each time; that isn't a new refund.
  if (returned - known <= (rate === 1 ? 0 : saved.data.length)) return 0;
  const left = Math.round((fromMinorUnits(returned - known, payment.currency) / rate) * 100);
  if (left <= 0) return 0;
  await shareRefund(db, orders, { id: refund?.id || `${payment.id}:${returned}`, left, provider });
  return 1;
}

// Square and PayPal only tell us that a dispute was opened; its answer is given in their own dashboard.
export async function recordGatewayDispute(payment, { provider }) {
  const order = await orderOf(payment);
  if (!order) return null;
  const db = adminClient();
  const row = {
    stripe_dispute_id: `${payment.provider}:${payment.id}`,
    order_id: order.id, event_id: order.event_id, project_id: order.project_id,
    amount: fromMinorUnits(payment.amount, payment.currency),
    currency: payment.currency,
    status: "Needs response",
    reason: `Opened in ${provider}. Answer it there.`,
    metadata: { source: payment.provider },
  };
  const { data, error } = await db.from("order_disputes").insert(row).select("id").single();
  if (error?.code === "23505") return null;
  if (error) throw new Error(`Save dispute: ${error.message}`);
  await db.from("order_events").insert({ order_id: order.id, project_id: order.project_id, type: "disputed", summary: row.reason, amount: row.amount, actor: provider });
  return data.id;
}
