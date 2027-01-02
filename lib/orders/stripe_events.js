import { fromMinorUnits } from "@geiger/pay";

import { freeOrderPlaces } from "@/lib/control/queries";
import { noteSponsorDispute, noteSponsorRefund } from "@/lib/conference/sponsorship_server";
import { noteRoomDispute, noteRoomRefund } from "@/lib/live/room_sales_server";
import { disputeDue, disputeReason, disputeStatus } from "@/lib/orders/dispute_rules";
import { closeRefundedPlan } from "@/lib/orders/plan_close";
import { stripeForChannel } from "@/lib/pay/server";
import { adminClient } from "@/lib/supabase/admin";

// Things that happen to a payment in Stripe after the sale: disputes, and refunds made in the Stripe dashboard. Safe to receive twice.

const idOf = (value) => (typeof value === "string" ? value : value?.id || null);

// The order behind a payment, or null: the ticket payment itself, one payment of a plan, or a change of seats.
async function orderForIntent(intentId) {
  if (!intentId) return null;
  const db = adminClient();
  const columns = "id, event_id, project_id, total, refunded_total, metadata";
  const direct = await db.from("event_orders").select(columns).eq("stripe_payment_intent_id", intentId).order("created_at").limit(1);
  if (direct.error) throw new Error(`Load order: ${direct.error.message}`);
  if (direct.data.length) return direct.data[0];
  const part = await db.from("order_installments").select("order_id").eq("payment_intent_id", intentId).limit(1);
  if (part.error) throw new Error(`Load payment plan: ${part.error.message}`);
  const change = part.data.length ? part : await db.from("seat_changes").select("order_id").eq("intent_id", intentId).limit(1);
  if (change.error) throw new Error(`Load seat change: ${change.error.message}`);
  if (!change.data.length) return null;
  const { data, error } = await db.from("event_orders").select(columns).eq("id", change.data[0].order_id).maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  return data;
}

export async function syncDispute(event, stripeAccount) {
  const dispute = event.data.object;
  const order = await orderForIntent(idOf(dispute.payment_intent));
  if (!order) {
    if (!(await noteSponsorDispute(dispute))) await noteRoomDispute(dispute);
    return null;
  }
  const db = adminClient();
  const { data: known, error: readError } = await db.from("order_disputes").select("id, metadata").eq("stripe_dispute_id", dispute.id).maybeSingle();
  if (readError) throw new Error(`Load dispute: ${readError.message}`);
  // Stripe doesn't promise an order; an older message never undoes a newer one.
  if (known && Number(known.metadata?.stripeAt) > event.created) return known.id;
  const row = {
    amount: fromMinorUnits(dispute.amount, dispute.currency),
    currency: dispute.currency,
    status: disputeStatus(dispute.status),
    reason: disputeReason(dispute.reason),
    evidence_due_at: disputeDue(dispute),
    metadata: { ...(known?.metadata || {}), source: "stripe", stripeStatus: dispute.status, stripeAccount, stripeAt: event.created },
  };
  if (known) {
    const { error } = await db.from("order_disputes").update(row).eq("id", known.id);
    if (error) throw new Error(`Save dispute: ${error.message}`);
    return known.id;
  }
  const { data, error } = await db
    .from("order_disputes")
    .insert({ ...row, stripe_dispute_id: dispute.id, order_id: order.id, event_id: order.event_id, project_id: order.project_id })
    .select("id")
    .single();
  // Two messages arrived together; the retry updates the row the other one made.
  if (error) throw new Error(`Save dispute: ${error.message}`);
  await db.from("order_events").insert({ order_id: order.id, project_id: order.project_id, type: "disputed", summary: row.reason, amount: row.amount, actor: "Stripe" });
  return data.id;
}

// The orders a payment covers: one, one per event for a season ticket, or one per person for a group booking.
export async function ordersOfPayment(order) {
  const kind = order.metadata?.season?.id ? "season" : order.metadata?.group?.id ? "group" : null;
  if (!kind) return [order];
  const { data, error } = await adminClient().from("event_orders").select("id, total, refunded_total").eq("project_id", order.project_id).eq(`metadata->${kind}->>id`, order.metadata[kind].id).order("id");
  if (error) throw new Error(`Load the payment's orders: ${error.message}`);
  return data;
}

const refundRef = (orders, id) => (order) => (order.id === orders[0].id ? id : `${id}:${order.id}`);

// Records a refund made at the provider on each order it covers, up to what that order has left. `left` is in hundredths.
// The first order keeps the provider's own id, so a second message adds nothing. An order with nothing left gives its seats back.
export async function shareRefund(db, orders, { id, left, provider }) {
  const ref = refundRef(orders, id);
  for (const order of orders) {
    const part = orders.length === 1 ? left : Math.min(left, Math.round((Number(order.total) - Number(order.refunded_total)) * 100));
    if (part <= 0) continue;
    const { data, error } = await db.rpc("issue_order_refund", {
      p_order_id: order.id,
      p_amount: part / 100,
      p_reason: `Refunded in ${provider}`,
      p_reason_code: "other",
      p_method: "original",
      p_actor: provider,
      p_stripe_refund_id: ref(order),
    });
    if (error) throw new Error(`Record refund: ${error.message}`);
    left -= part;
    order.refunded_total = Number(order.refunded_total) + part / 100;
    const row = Array.isArray(data) ? data[0] : data;
    const over = Number(row?.order_total) > 0 && Number(row.refunded_total) >= Number(row.order_total);
    if (over || (await closeRefundedPlan(db, order, { refundedTotal: Number(row?.refunded_total ?? order.refunded_total), actor: provider }))) {
      await freeOrderPlaces(db, order.id, provider);
    }
  }
}

// A refund made in the Stripe dashboard is recorded on the order too. The ones Geiger sends carry the order's id and are recorded where they're sent.
export async function recordOutsideRefunds(event, stripeAccount) {
  const charge = event.data.object;
  const intentId = idOf(charge.payment_intent);
  const order = await orderForIntent(intentId);
  // A sponsorship or a room sold on its own isn't a ticket order. The charge carries the running total, so the same message twice changes nothing.
  if (!order) return intentId && ((await noteSponsorRefund(intentId, charge.amount_refunded)) || (await noteRoomRefund(intentId, charge.amount_refunded))) ? 1 : 0;
  const { stripe, options } = stripeForChannel({ kind: "connected", stripeAccount });
  const refunds = await stripe.refunds.list({ payment_intent: intentId, limit: 100 }, options);
  const db = adminClient();
  for (const [table, column] of [["seat_changes", "intent_id"], ["order_installments", "payment_intent_id"]]) {
    const noted = await db.from(table).update({ refunded: charge.amount_refunded }).eq(column, intentId);
    if (noted.error) throw new Error(`Save refund: ${noted.error.message}`);
  }
  const orders = await ordersOfPayment(order);
  let recorded = 0;
  for (const refund of refunds.data.filter((r) => !r.metadata?.orderId && r.status !== "failed" && r.status !== "canceled")) {
    // An order paid in another currency is kept in the event's own, so the refund goes back at the same rate.
    const rate = Number(order.metadata?.charge?.rate) || 1;
    const amount = Math.round((fromMinorUnits(refund.amount, refund.currency) / rate) * 100) / 100;
    const known = await db.from("order_refunds").select("amount").in("stripe_refund_id", orders.map(refundRef(orders, refund.id)));
    if (known.error) throw new Error(`Load refunds: ${known.error.message}`);
    const left = Math.round((amount - known.data.reduce((sum, r) => sum + Number(r.amount), 0)) * 100);
    await shareRefund(db, orders, { id: refund.id, left, provider: "Stripe" });
    recorded += 1;
  }
  return recorded;
}
