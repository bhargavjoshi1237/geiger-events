import { withControl } from "@/lib/control/http";
import { CONTROL_CAPABILITIES } from "@/lib/control/profile";
import { actorOf, readJson, recordScope } from "@/lib/control/scope";
import { refundOrder } from "@/lib/orders/refund";

// POST { amount, reasonCode?, reason?, method? } — app versions that send no method tell staff to return the money themselves, so those only record it.
export async function POST(request, { params }) {
  const { orderId } = await params;
  return withControl(request, async (ctx) => {
    const body = await readJson(request);
    await recordScope(ctx, {
      table: "event_orders",
      id: orderId,
      columns: "id,event_id",
      permission: CONTROL_CAPABILITIES.refund,
      notFound: "Order not found.",
    });
    const { refunded, stripe } = await refundOrder({ orderId, body, actor: actorOf(ctx.token) });
    return { refunded, stripe };
  });
}
