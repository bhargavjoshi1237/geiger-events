import { refundSponsorship } from "@/lib/conference/sponsorship_server";
import { staffAction } from "@/lib/orders/staff";

// POST { id, action: "refund" }: sends a sponsor's online payment back and opens the spot again. For staff who may refund orders.
export function POST(request) {
  return staffAction(request, { table: "sponsorship_orders", label: "conference.sponsorships" }, ({ row, body }) =>
    body.action === "refund" ? refundSponsorship(row.id) : { error: "Choose what to do with this sponsorship.", status: 400 },
  );
}
