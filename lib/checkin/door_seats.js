import { guestViews } from "@/lib/control/guests/seats";
import { seatFields } from "@/lib/seating/seat_fields";
import { seatsForOrders } from "@/lib/supabase/order_seats";

// Server-only: where the guests of an event sit, for the Control app's check-in screen.

// A paid guest's registration finds its seats by email, exactly as the guest list does.
async function registrationSeats(db, eventId, ids) {
  if (!ids.length) return new Map();
  const { data, error } = await db.from("registrations").select("id,email").eq("event_id", eventId).in("id", [...new Set(ids)]);
  if (error) {
    console.error("[checkin.registrationSeats]", error.message);
    return new Map();
  }
  return new Map((await guestViews(db, eventId, data)).map((guest) => [guest.id, guest.seats]));
}

// { seats, seatLabel } for each { orderId?, registrationId? }, in order. A failed read leaves the seats out; it never stops a check-in.
export async function seatsForGuests(db, eventId, guests) {
  const [bought, registered] = await Promise.all([
    seatsForOrders(guests.map((g) => g.orderId), { client: db }),
    registrationSeats(db, eventId, guests.filter((g) => !g.orderId && g.registrationId).map((g) => g.registrationId)),
  ]);
  return guests.map((g) => seatFields(g.orderId ? bought?.get(g.orderId)?.seats : registered.get(g.registrationId)));
}
