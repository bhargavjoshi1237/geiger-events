import { settleSponsorship } from "@/lib/conference/sponsorship_server";
import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { settleRoomPurchase } from "@/lib/live/room_sales_server";
import { settleInstallment } from "@/lib/orders/plans";
import { settleSeatChange } from "@/lib/orders/seat_changes";
import { settleTransferFee } from "@/lib/orders/transfers";
import { confirmChannel } from "@/lib/pay/server";
import { enrollFromSession } from "@/lib/portal/memberships";
import { settleSeason } from "@/lib/seasons/server";

const HANDLERS = { membership: enrollFromSession, installment: settleInstallment, transfer: settleTransferFee, seat_change: settleSeatChange, sponsorship: settleSponsorship, season: settleSeason, room_purchase: settleRoomPurchase };

// Paid sessions that aren't ticket orders. False for a ticket order; throws when a payment couldn't be booked, so Stripe sends it again.
export async function fulfilOther(session, channel) {
  const handle = HANDLERS[session?.metadata?.kind];
  if (!handle) return false;
  if (session.payment_status !== "paid") return true;
  const base = `${SUITE_ORIGIN}${process.env.NEXT_PUBLIC_BASE_PATH || ""}`;
  if (!(await handle(session, { channel, confirm: confirmChannel, base }))) {
    throw new Error(`${session.metadata.kind} session ${session.id} is paid but not booked`);
  }
  return true;
}
