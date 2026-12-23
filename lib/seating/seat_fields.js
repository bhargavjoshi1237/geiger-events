import { seatSummary } from "./seat_labels.js";

// The two seat fields every order, ticket and guest carries, from a list of { section, row, seat }.
export function seatFields(seats) {
  const list = Array.isArray(seats) ? seats.filter(Boolean) : [];
  return { seats: list, seatLabel: seatSummary(list) };
}

// The same two fields for the developer API and webhooks, whose names are snake_case.
export function apiSeatFields(seats) {
  const { seats: list, seatLabel } = seatFields(seats);
  return { seats: list, seat_label: seatLabel };
}

// Adds them to a list of orders. `byOrder` is what seatsForOrders returned; when that read failed (null) the seats are left out.
export function withOrderSeats(orders, byOrder, idOf = (o) => o.id) {
  return orders.map((o) => ({ ...o, ...seatFields(byOrder?.get(idOf(o))?.seats) }));
}
