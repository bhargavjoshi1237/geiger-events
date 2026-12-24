// What an order holds, ticket by ticket. One order can mix ticket types when seats have price levels; every other order is a single line.

// From a raw event_orders row: [{ ticketId, name, qty, price, unit }], `unit` being the price after early bird.
export function orderLines(row) {
  const lines = row?.metadata?.lines;
  if (Array.isArray(lines) && lines.length) {
    return lines.map((line) => ({
      ticketId: line.ticketId != null ? String(line.ticketId) : null,
      name: line.name || "Ticket",
      qty: Math.max(1, Number(line.qty) || 1),
      price: Number(line.price) || 0,
      unit: Number(line.unit ?? line.price) || 0,
    }));
  }
  const unit = Number(row?.ticket_price) || 0;
  const tier = row?.metadata?.tierId;
  return [
    {
      ticketId: tier != null && tier !== "" ? String(tier) : null,
      name: row?.ticket_name || "General Admission",
      qty: Math.max(1, Number(row?.quantity) || 1),
      price: unit,
      unit,
    },
  ];
}

// The one name an order goes by: "Adult", or "2 × Adult, 1 × Child" when it mixes.
export function linesName(lines) {
  if (!lines?.length) return "";
  if (lines.length === 1) return lines[0].name;
  return lines.map((line) => `${line.qty} × ${line.name}`).join(", ");
}

// Seats grouped into lines by the ticket chosen for each, in the event's own ticket order.
export function linesFromSeats(seatIds, seatTickets, tickets) {
  const byTicket = new Map();
  for (const seatId of seatIds || []) {
    const id = String(seatTickets?.[seatId] ?? "");
    if (byTicket.has(id)) byTicket.get(id).push(seatId);
    else byTicket.set(id, [seatId]);
  }
  return (tickets || [])
    .filter((ticket) => byTicket.has(String(ticket.id)))
    .map((ticket) => {
      const ids = byTicket.get(String(ticket.id));
      return { ticketId: String(ticket.id), name: ticket.name || "Ticket", qty: ids.length, price: Number(ticket.price) || 0, seatIds: ids };
    });
}

// An order's money shared across its lines by what each cost, so per-ticket reports add up to the order exactly.
export function splitByLine(lines, amount) {
  const total = Math.round((Number(amount) || 0) * 100);
  const weights = lines.map((line) => Math.max(0, line.unit * line.qty));
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = total;
  return lines.map((line, i) => {
    const share = i === lines.length - 1 ? left : Math.round(sum > 0 ? (total * weights[i]) / sum : (total * line.qty) / lines.reduce((n, l) => n + l.qty, 0));
    left -= share;
    return share / 100;
  });
}
