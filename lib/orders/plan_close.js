import { fromMinorUnits } from "@geiger/pay";

const cents = (n) => Math.round((Number(n) || 0) * 100);

// Once everything paid on a payment plan has gone back, the purchase is over: the order is cancelled, and that stops its later payments.
// True when it did. `db` is the server's own client.
export async function closeRefundedPlan(db, order, { refundedTotal, actor = "" }) {
  if (!order.metadata?.plan) return false;
  const paid = await db.from("order_installments").select("amount,currency").eq("order_id", order.id).eq("status", "paid");
  if (paid.error) throw new Error(`Load payment plan: ${paid.error.message}`);
  const total = paid.data.reduce((sum, row) => sum + cents(fromMinorUnits(Number(row.amount), row.currency)), 0);
  if (!total || cents(refundedTotal) < total) return false;
  const closed = await db.from("event_orders").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", order.id).is("cancelled_at", null).select("id");
  if (closed.error) throw new Error(`Close payment plan: ${closed.error.message}`);
  if (!closed.data.length) return false;
  const logged = await db.from("order_events").insert({
    order_id: order.id, project_id: order.project_id, type: "cancelled", actor,
    summary: "Everything paid on the payment plan was refunded, so the order was cancelled and no more payments are taken",
  });
  if (logged.error) console.error("[plans.close]", order.id, logged.error.message);
  return true;
}
