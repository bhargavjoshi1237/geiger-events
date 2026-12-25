import { ownBaseUrl } from "@/lib/net/return_url";
import { staffAction } from "@/lib/orders/staff";
import { sendTicketConfirmation } from "@/lib/stripe/fulfill-checkout";
import { adminClient } from "@/lib/supabase/admin";

const REFUSED = {
  closed: "This order was cancelled or refunded, so it has no ticket to replace.",
  transferring: "This ticket is being transferred. Cancel the transfer first.",
};
const COLUMNS = "id, event_id, project_id, buyer_name, buyer_email, ticket_name, quantity, total, metadata";

// POST { id }: replaces an order's ticket code and emails the buyer the new one. The answer carries the order's new id.
export function POST(request) {
  return staffAction(request, { table: "event_orders", columns: COLUMNS, label: "orders.reissue", capability: "edit" }, async ({ row, actor }) => {
    const { data, error } = await adminClient().rpc("reissue_ticket", { p_order: row.id, p_actor: actor });
    if (error) throw new Error(error.message);
    const result = Array.isArray(data) ? data[0] : data;
    if (!result?.ok) return { error: REFUSED[result?.reason] || "The code couldn't be replaced. Please try again.", status: 409 };
    const sent = row.buyer_email
      ? await sendTicketConfirmation({
          orderId: result.new_order_id,
          eventId: row.event_id,
          to: row.buyer_email,
          name: row.buyer_name,
          ticketName: row.ticket_name,
          quantity: row.quantity,
          total: row.total,
          eventUrl: row.metadata?.ticketEmail?.eventUrl || `${ownBaseUrl(request)}/e/${row.event_id}`,
        })
      : null;
    return { orderId: result.new_order_id, emailed: sent?.ok === true, to: row.buyer_email || "" };
  });
}
