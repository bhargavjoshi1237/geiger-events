import { getOrderPublic } from "@/lib/portal/reads";
import { liveTicketImage } from "@/lib/passes/live_ticket_image";
import { ticketQrPng } from "@/lib/passes/ticket_qr_png";
import { getQrTicketsConfig } from "@/lib/passes/ticket_qr_settings";

// Signed out by design: an emailed ticket shows this image to someone who isn't signed in. The order id is the proof, as it is for the scanner.
export async function GET(_request, { params }) {
  const { orderId } = await params;
  const order = await getOrderPublic(orderId);
  if (!order) return new Response("Not found.", { status: 404 });
  if (order.liveCode) return liveTicketImage();

  let png;
  try {
    png = await ticketQrPng(order.id, await getQrTicketsConfig(order.projectId));
  } catch (e) {
    console.error("[tickets.qr]", e);
    return new Response("QR unavailable.", { status: 500 });
  }

  return new Response(png, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
