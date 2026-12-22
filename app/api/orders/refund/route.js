import { NextResponse } from "next/server";

import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { refundOrder } from "@/lib/orders/refund";
import { UUID_RE, userClient } from "@/lib/sourcing/server";
import { authorizeEventAction } from "@/lib/staff_access/access";
import { ApiError } from "@/lib/staff_access/errors";

const fail = (error, status) => NextResponse.json({ ok: false, error }, { status });

// POST { orderId, amount, reasonCode, reason, method } — refunds an order from the dashboard: the buyer's card for "original", record only otherwise.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!UUID_RE.test(String(body?.orderId || ""))) return fail("Invalid request.", 400);
  try {
    const session = await userClient(request);
    if (!session) return fail("Sign in to continue.", 401);
    const { data: order, error } = await session.sb
      .from("event_orders")
      .select("id,event_id,project_id")
      .eq("id", body.orderId)
      .maybeSingle();
    if (error) {
      console.error("[orders.refund]", error.message);
      return fail("Couldn't load the order. Nothing was refunded.", 503);
    }
    if (!order) return fail("Order not found.", 404);

    // Gives a member who has never opened the team screen the role their organization implies.
    await session.sb.rpc("rbac_ensure_membership", { p_project_id: order.project_id, p_default_role: null });
    await authorizeEventAction({ kind: "staff", id: session.user.id }, order.event_id, CONTROL_CAPABILITIES.refund);

    const result = await refundOrder({ orderId: order.id, body, actor: session.user.email || "" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiError) return fail(error.message, error.status);
    console.error("[orders.refund]", error);
    return fail("Something went wrong. Check the order before trying again.", 500);
  }
}
