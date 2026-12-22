import { withControl } from "@/lib/control/http";
import { eventsById } from "@/lib/control/money/queries";
import { refundRequestView } from "@/lib/control/money/views";
import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { ORDER_COLUMNS, orderView } from "@/lib/control/records";
import { actorOf, must, readJson, recordScope } from "@/lib/control/scope";
import { refundOrder } from "@/lib/orders/refund";
import { ApiError } from "@/lib/staff_access/errors";

// POST { amount?, method? } — refunds the request's order, then marks it Refunded. No method means record only, as older app versions say.
export async function POST(request, { params }) {
  const { id } = await params;
  return withControl(request, async (ctx) => {
    const body = await readJson(request);
    const scope = await recordScope(ctx, {
      table: "refund_requests",
      id,
      columns: "*",
      permission: CONTROL_CAPABILITIES.refund,
      notFound: "Refund request not found.",
    });
    const req = scope.row;
    if (req.deleted_at) throw new ApiError("not_found", 404, "Refund request not found.");
    if (req.status === "Refunded") throw new ApiError("invalid_state", 409, "This request has already been refunded.");
    if (!req.order_id) throw new ApiError("invalid_state", 409, "This request isn't linked to an order, so refund it from the dashboard.");

    const order = must(await scope.db.from("event_orders").select(ORDER_COLUMNS).eq("id", req.order_id).maybeSingle(), "money.requestOrder");
    // The user was cleared for the request's event, so the order must belong to it.
    if (!order || order.event_id !== req.event_id) throw new ApiError("not_found", 404, "The order on this request no longer exists.");
    const left = orderView(order).refundable;
    if (left <= 0) throw new ApiError("invalid_state", 409, "Nothing is left to refund on this order.");

    // Without an amount, refund what was asked for, never more than what's left.
    const asked = body.amount === undefined ? Math.min(Number(req.amount) || left, left) : body.amount;
    const { refunded, stripe } = await refundOrder({
      orderId: order.id,
      body: { amount: asked, reasonCode: "requested_by_customer", reason: req.reason || "Refund request", method: body.method },
      actor: actorOf(ctx.token),
    });

    const row = must(await scope.db.from("refund_requests").update({ status: "Refunded" }).eq("id", id).select("*").single(), "money.requestDone");
    const events = await eventsById(scope.db, [row.event_id]);
    return { request: refundRequestView(row, events.get(row.event_id)), refunded, stripe };
  });
}
