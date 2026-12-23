import { packMetadata, unpackMetadata } from "./metadata_chunks.js";

// A mixed order in Stripe metadata: its seat ids once, line after line, and [ticketId, name, qty, price] per line to divide them again.

// Null when it doesn't fit. Without `lines` it is just the seats.
export function packSeats(seatIds, lines = null) {
  if (!lines) return packMetadata("seatIds", seatIds);
  const seats = packMetadata("seatIds", lines.flatMap((line) => line.seatIds));
  const sold = packMetadata("lines", lines.map((line) => [line.ticketId, line.name, line.qty, line.price]));
  return seats && sold ? { ...seats, ...sold } : null;
}

// The lines as they were charged, or null for an order of one ticket type.
export function unpackLines(metadata) {
  const rows = unpackMetadata(metadata, "lines");
  if (!rows) return null;
  const seatIds = unpackMetadata(metadata, "seatIds") || [];
  let at = 0;
  return rows.map(([ticketId, name, qty, price]) => ({ ticketId, name, qty, price, seatIds: seatIds.slice(at, (at += qty)) }));
}
