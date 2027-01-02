import { refundRoomPurchase, sellingState } from "@/lib/live/room_sales_server";
import { UUID, withStaff } from "@/lib/messaging/guard";
import { staffAction } from "@/lib/orders/staff";

// GET ?projectId=&eventId=: whether rooms can be sold here, and in which currency. For the access settings.
export function GET(request) {
  const asked = new URL(request.url).searchParams;
  const eventId = asked.get("eventId") || "";
  return withStaff(request, asked.get("projectId"), "events.event.edit", ({ projectId }) => sellingState(projectId, UUID.test(eventId) ? eventId : ""));
}

// POST { id, action: "refund" }: sends the money for one purchase back and closes the room for that buyer. For staff who may refund orders.
export function POST(request) {
  return staffAction(request, { table: "room_purchases", label: "conference.room_sales" }, ({ row, body }) =>
    body.action === "refund" ? refundRoomPurchase(row.id) : { error: "Choose what to do with this purchase.", status: 400 },
  );
}
