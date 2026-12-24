import { adminClient } from "@/lib/supabase/admin";

// Credits a completed order to the affiliate whose link or code brought the buyer. Safe to repeat: an order earns one commission.
export async function recordAffiliateSale({ orderId, ref = "", code = "" }) {
  if (!orderId || (!ref && !code)) return;
  try {
    const { error } = await adminClient().rpc("record_affiliate_sale", { p_order_id: orderId, p_ref: ref || null, p_code: code || null });
    if (error) console.error(`[affiliates] no commission recorded for order ${orderId}`, error.message);
  } catch (e) {
    console.error(`[affiliates] no commission recorded for order ${orderId}`, e);
  }
}
