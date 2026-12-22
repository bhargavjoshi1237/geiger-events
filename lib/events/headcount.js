const buyer = (row) => `${row.eventId}|${String(row.email || "").trim().toLowerCase()}`;

// Booking a ticket also files a registration for the buyer. These are the orders without one, so adding both counts nobody twice.
export function ordersWithoutRegistration(orders, registrations) {
  const filed = new Set(registrations.map(buyer));
  return orders.filter((order) => !filed.has(buyer(order)));
}
