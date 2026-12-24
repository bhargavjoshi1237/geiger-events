
export const TIME_BANDS = [
  { value: "morning", label: "Morning", hint: "5am – 12pm" },
  { value: "afternoon", label: "Afternoon", hint: "12pm – 5pm" },
  { value: "evening", label: "Evening", hint: "5pm – 9pm" },
  { value: "night", label: "Night", hint: "9pm – 5am" },
];

export const BAND_MAP = TIME_BANDS.reduce((m, b) => ({ ...m, [b.value]: b }), {});

export const bandLabel = (band) => BAND_MAP[band]?.label || "Any time";

// The TIME_BANDS value for a slot start, using the local hour; a missing or invalid start falls back to "afternoon".
export function bandFromTime(start) {
  const d = start instanceof Date ? start : parseSlotDate(start);
  if (!d || Number.isNaN(d.getTime())) return "afternoon";
  const h = d.getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 21) return "evening";
  return "night";
}

export function parseSlotDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const EMPTY_SLOT = {
  label: "",
  description: "",
  start: "",
  end: "",
  band: "afternoon",
  capacity: 0,
  priceDelta: 0,
  allowedTickets: "all",
  location: "",
  bookingCutoffHours: null,
  minPerOrder: 1,
  maxPerOrder: null,
  color: "",
  enabled: true,
};

export function normalizeSlot(slot) {
  if (!slot) return null;
  return {
    ...EMPTY_SLOT,
    ...slot,
    capacity: Number(slot.capacity) || 0,
    priceDelta: Number(slot.priceDelta) || 0,
    minPerOrder: Number(slot.minPerOrder) || 1,
    maxPerOrder: slot.maxPerOrder == null ? null : Number(slot.maxPerOrder) || null,
    bookingCutoffHours:
      slot.bookingCutoffHours == null ? null : Number(slot.bookingCutoffHours) || null,
    enabled: slot.enabled !== false,
  };
}

// Places left in a slot; a capacity of 0 means unlimited, so it returns Infinity.
export function slotRemaining(slot, slotsSold) {
  const cap = Number(slot?.capacity) || 0;
  if (cap <= 0) return Infinity;
  const sold = Number(slotsSold?.[slot.id]) || 0;
  return Math.max(0, cap - sold);
}

export function slotAllowsTicket(slot, ticketId) {
  const at = slot?.allowedTickets;
  if (at === "all" || !Array.isArray(at) || !at.length) return true;
  return ticketId != null && at.includes(String(ticketId));
}

export function hoursUntilSlot(slot, now = new Date()) {
  const d = parseSlotDate(slot?.start);
  if (!d) return null;
  return (d.getTime() - now.getTime()) / 3600000;
}

export function slotBookingStatus(slot, { ticketId, qty = 1, slotsSold, now = new Date() } = {}) {
  if (!slot || slot.enabled === false) return { bookable: false, reason: "unavailable" };
  if (!slotAllowsTicket(slot, ticketId)) return { bookable: false, reason: "ticket" };
  const hrs = hoursUntilSlot(slot, now);
  if (slot.bookingCutoffHours != null && hrs != null && hrs < Number(slot.bookingCutoffHours)) {
    return { bookable: false, reason: "cutoff" };
  }
  const remaining = slotRemaining(slot, slotsSold);
  if (slot.maxPerOrder && qty > slot.maxPerOrder) return { bookable: false, remaining, reason: "limit" };
  // A full slot is never sold: the booking would be refused after the buyer has paid.
  if (remaining < qty) return { bookable: false, remaining, reason: "full" };
  return { bookable: true, remaining };
}

// `ticketIds` lists the tickets of a mixed order: only slots every one of them may book are left.
export function eventSlots(event, { ticketId, ticketIds } = {}) {
  const raw = Array.isArray(event?.slots) ? event.slots : [];
  const slots = raw.map(normalizeSlot).filter(Boolean);
  if (ticketIds?.length) return slots.filter((s) => ticketIds.every((id) => slotAllowsTicket(s, id)));
  if (ticketId === undefined) return slots;
  return slots.filter((s) => slotAllowsTicket(s, ticketId));
}

export function slotBookingEnabled(event) {
  const cfg = event?.slotBooking;
  if (!cfg?.enabled) return false;
  return eventSlots(event).some((s) => s.enabled !== false);
}

export function slotBookingRequired(event) {
  return slotBookingEnabled(event) && event?.slotBooking?.required !== false;
}
