import { fromMinorUnits } from "@geiger/pay";

import { eventCurrency } from "@/lib/events/currencies";
import { refundTerms } from "@/lib/orders/buyer_terms";
import { refundOrder } from "@/lib/orders/refund";
import { memberOrder } from "@/lib/orders/transfers";
import { emailPattern } from "@/lib/portal/email_pattern";
import { adminClient } from "@/lib/supabase/admin";

const OPEN_STATUSES = ["Requested", "Approved"];

export async function listMemberRefunds(email) {
  const sb = adminClient();
  if (!sb || !email) return {};
  const { data, error } = await sb
    .from("refund_requests")
    .select("id, order_id, status, reason, amount, created_at")
    .ilike("buyer_email", emailPattern(email))
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[portal.refunds.list]", error.message);
    return {};
  }
  const byOrder = {};
  for (const r of data || []) {
    if (r.order_id && !(r.order_id in byOrder)) {
      byOrder[r.order_id] = {
        id: r.id,
        status: r.status || "Requested",
        reason: r.reason || "",
        amount: Number(r.amount || 0),
        createdAt: r.created_at,
      };
    }
  }
  return byOrder;
}

// Stripe's own fee on this payment, in the order's currency. Null when it isn't known, so nobody guesses it.
function paymentFee(order, currency) {
  const charge = order.stripe_payment_details?.checkoutSession?.payment_intent?.latest_charge;
  const balance = charge?.balance_transaction;
  if (!balance || typeof balance !== "object" || balance.currency !== currency || order.metadata?.group || order.metadata?.plan || order.metadata?.season) return null;
  return fromMinorUnits(balance.fee, currency);
}

async function memberRefund(email, orderId) {
  const found = await memberOrder(email, orderId, "stripe_session_id, stripe_payment_details");
  if (!found) return null;
  const currency = eventCurrency(found.event);
  return { ...found, currency, terms: refundTerms(found.event, found.order, { fee: paymentFee(found.order, currency) }) };
}

// What the portal says before a buyer asks: whether they may, and how much would come back.
export async function refundOptions(email, orderId) {
  const found = await memberRefund(email, orderId);
  return found ? { ...found.terms, currency: found.currency } : null;
}

// Someone already let in gets their refund looked at by the organiser. So does anyone when the door can't be read.
async function wasUsed(sb, order) {
  // The guest list has a code of its own that opens the same door.
  const guests = await sb.from("registrations").select("id").eq("event_id", order.event_id).ilike("email", emailPattern(order.buyer_email)).is("deleted_at", null);
  const ids = (guests.data || []).map((r) => r.id);
  const door = await sb.from("checkin_attendance").select("id").eq("event_id", order.event_id).is("deleted_at", null).or([`order_id.eq.${order.id}`, ...(ids.length ? [`registration_id.in.(${ids.join(",")})`] : [])].join(",")).limit(1);
  const error = guests.error || door.error;
  if (error) console.error("[portal.refunds.door]", error.message);
  return Boolean(error) || door.data.length > 0;
}

export async function fileRefund({ email, name, orderId, reason }) {
  const sb = adminClient();
  if (!sb) return { error: "Unavailable." };
  if (!orderId) return { error: "Missing order." };
  const found = await memberRefund(email, orderId);
  if (!found) return { error: "Order not found." };
  const { order, terms } = found;
  if (!terms.allowed) return { error: terms.reason };

  const { data: existing, error: openError } = await sb
    .from("refund_requests")
    .select("id")
    .eq("order_id", orderId)
    .is("deleted_at", null)
    .in("status", OPEN_STATUSES)
    .limit(1);
  if (openError) {
    console.error("[portal.refunds.open]", openError.message);
    return { error: "Couldn't submit your request." };
  }
  if (existing.length) return { error: "A refund request is already in progress." };

  const why = String(reason || "").slice(0, 1000);
  const { data: request, error } = await sb
    .from("refund_requests")
    .insert({
      project_id: order.project_id,
      event_id: order.event_id,
      order_id: order.id,
      buyer_name: order.buyer_name || name || "",
      buyer_email: order.buyer_email || email,
      reason: why,
      amount: terms.amount,
      status: "Requested",
      metadata: { source: "portal", keepsFee: terms.keepsFee },
    })
    .select("id")
    .single();
  if (error) {
    console.error("[portal.refunds.file]", error.message);
    return { error: "Couldn't submit your request." };
  }

  const cardPaid = Boolean(order.stripe_session_id || order.metadata?.group);
  if (!terms.auto || !cardPaid || (await wasUsed(sb, order))) return { ok: true, refunded: false };
  try {
    await refundOrder({ orderId: order.id, body: { amount: terms.amount, reasonCode: "requested_by_customer", reason: why, method: "original" }, actor: "Automatic refund" });
  } catch (e) {
    // The request stays open, so the organiser still sees it and can send the refund themselves.
    console.error("[portal.refunds.auto]", order.id, e?.message || e);
    return { ok: true, refunded: false };
  }
  const saved = await sb.from("refund_requests").update({ status: "Refunded" }).eq("id", request.id);
  if (saved.error) console.error("[portal.refunds.done]", saved.error.message);
  return { ok: true, refunded: true };
}
