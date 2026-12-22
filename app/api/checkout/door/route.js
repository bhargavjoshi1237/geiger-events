import { NextResponse } from "next/server";

import { salesClosed } from "@/lib/events/sale_checks";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";
import { buyTicket } from "@/lib/supabase/orders";

// Door and kiosk sales. The staff access code is the credential; the price comes from the event, never the device.

const DOOR_METHODS = new Set(["cash", "card", "comp"]);
const MAX_DOOR_QTY = 10;

const fail = (error, status) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request) {
  const admin = adminClient();
  if (!admin) return fail("Door sales aren't configured.", 503);

  const body = await request.json().catch(() => null);
  const { eventId, code, ticketId = null, quantity = 1, method = "", name = "", email = "" } = body || {};
  if (!eventId || !code) return fail("Missing event or access code.", 400);

  const { data: role, error } = await admin.rpc("checkin_validate_code", {
    p_event: eventId,
    p_code: String(code),
    p_type: null,
  });
  if (error) {
    console.error("[checkout.door]", error.message);
    return fail("Couldn't check the access code. Please try again.", 503);
  }
  const kiosk = role?.type === "kiosk";
  if (!kiosk && !(role?.type === "staff" && role.permissions?.canSell)) {
    return fail("This access code can't sell tickets.", 403);
  }
  if (!kiosk && !DOOR_METHODS.has(method)) return fail("Choose how the guest paid.", 400);

  const event = await getEvent(eventId, { client: admin });
  if (!event) return fail("Event not found.", 404);
  // The door keeps selling after an event is marked Sold out or Ended, but a draft sells nowhere.
  if (event.status === "Draft") return fail(salesClosed(event), 409);
  const tickets = Array.isArray(event.tickets) ? event.tickets : [];
  const ticket = tickets.length
    ? tickets.find((t) => String(t.id) === String(ticketId))
    : { id: null, name: "General Admission", price: 0 };
  if (!ticket) return fail("That ticket isn't on sale any more.", 409);

  const price = Math.max(0, Number(ticket.price) || 0);
  // A kiosk takes no money, so it only hands out free tickets.
  if (kiosk && price > 0) return fail("Please buy this ticket from a member of staff.", 409);

  const unit = method === "comp" ? 0 : price;
  const qty = kiosk ? 1 : Math.min(MAX_DOOR_QTY, Math.max(1, Math.floor(Number(quantity) || 1)));
  const res = await buyTicket(
    {
      eventId,
      name: String(name).trim(),
      email: String(email).trim(),
      ticket: ticket.name || "Ticket",
      ticketId: ticket.id ?? null,
      price: unit,
      quantity: qty,
      selections: kiosk ? { channel: "kiosk" } : { doorMethod: method },
    },
    { client: admin },
  );
  if (!res.ok) {
    return fail(res.soldOut ? "That ticket is sold out." : "Couldn't complete the sale.", res.soldOut ? 409 : 502);
  }
  return NextResponse.json({ ok: true, orderId: res.orderId, total: unit * qty });
}
