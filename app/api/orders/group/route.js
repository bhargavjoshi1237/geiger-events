import { ownBaseUrl } from "@/lib/net/return_url";
import { decideGroupRequest } from "@/lib/orders/group_requests";
import { staffAction } from "@/lib/orders/staff";

// POST { id, approve }: the organiser's answer to a group order that waits for them. The buyer is emailed.
export function POST(request) {
  return staffAction(request, { table: "group_purchases", label: "orders.group" }, ({ row, body }) =>
    decideGroupRequest(row.id, { approve: body.approve === true, base: ownBaseUrl(request) }),
  );
}
