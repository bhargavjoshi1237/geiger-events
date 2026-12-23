"use client";

import { toast } from "sonner";

const lost = { ok: false, error: "Couldn't reach the server. Try again." };

// Emails an order's tickets to its buyer: { ok, status: "sent" | "off" | "failed", to }.
async function sendTicketsEmail(orderId) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/orders/tickets-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId }),
    });
    return (await res.json().catch(() => null)) || lost;
  } catch (e) {
    console.error("[seating.ticketsEmail]", e);
    return lost;
  }
}

export async function emailTickets(orderId) {
  const id = toast.loading("Sending the ticket…");
  const res = await sendTicketsEmail(orderId);
  if (res.status === "sent") toast.success(res.to ? `Ticket sent to ${res.to}.` : "Ticket sent.", { id });
  else if (res.status === "off") toast.info("Ticket emails are turned off, so nothing was sent.", { id });
  else toast.error(res.error || "Couldn't send the ticket. Try again.", { id });
}
