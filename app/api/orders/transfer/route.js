import { ownBaseUrl } from "@/lib/net/return_url";
import { staffAction } from "@/lib/orders/staff";
import { decideTransfer } from "@/lib/orders/transfers";

// POST { id, approve }: the organiser's answer to a transfer that waits for them.
export function POST(request) {
  return staffAction(request, { table: "ticket_transfers", label: "orders.transfer" }, ({ row, body, actor }) =>
    decideTransfer(row.id, { approve: body.approve === true, actor, base: ownBaseUrl(request) }),
  );
}
