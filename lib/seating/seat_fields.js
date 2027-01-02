import { seatSummary } from "./seat_labels.js";

// The two seat fields every order, ticket and guest carries, from a list of { section, row, seat }.
export function seatFields(seats) {
  const list = Array.isArray(seats) ? seats.filter(Boolean) : [];
  return { seats: list, seatLabel: seatSummary(list) };
}

// What to know about the seats on a ticket, a line for each different note, naming the seats when it's only some of them.
export function seatNotes(seats) {
  const list = (Array.isArray(seats) ? seats : []).filter(Boolean);
  const said = [...new Set(list.map((s) => s.note).filter(Boolean))];
  return said.map((note) => {
    const own = list.filter((s) => s.note === note);
    return own.length === list.length ? note : `${note} (${seatSummary(own)})`;
  });
}

// The same two fields for the developer API and webhooks, whose names are snake_case.
export function apiSeatFields(seats) {
  const { seats: list, seatLabel } = seatFields(seats);
  return { seats: list.map(({ section, row, seat }) => ({ section, row, seat })), seat_label: seatLabel };
}

// Adds them to a list of orders. `byOrder` is what seatsForOrders returned; when that read failed (null) the seats are left out.
export function withOrderSeats(orders, byOrder, idOf = (o) => o.id) {
  return orders.map((o) => ({ ...o, ...seatFields(byOrder?.get(idOf(o))?.seats) }));
}
