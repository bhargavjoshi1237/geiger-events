// Turning a scanned code into a check-in lookup, and check-in refusals into staff-facing text.

const UUID = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;

// Tickets, badges, the portal and the app encode a full order or registration id, sometimes inside a URL.
export function scanQuery(text) {
  const raw = String(text ?? "").trim();
  const match = raw.match(UUID);
  if (!match) return { query: raw, id: null };
  const hex = match[0].replace(/-/g, "").toLowerCase();
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { query: id, id };
}

// The row a scan means: the exact id, then the exact 8-character code, then a lone result.
export function pickScanMatch(rows, text) {
  if (!rows?.length) return null;
  const { query, id } = scanQuery(text);
  if (id) return rows.find((r) => r.registrationId === id || r.orderId === id) || null;
  const code = query.toUpperCase();
  return rows.find((r) => r.ticketCode === code) || (rows.length === 1 ? rows[0] : null);
}

const REASONS = {
  cancelled: "This ticket was cancelled",
  refunded: "This ticket was refunded",
  waitlisted: "This guest is still on the waitlist",
  pending: "This registration is waiting for approval",
  declined: "This registration was declined",
  not_found: "That ticket isn't for this event",
  transferred: "This code was replaced when the ticket was passed on or reissued. Ask for the new ticket",
  no_zone_access: "This ticket doesn't include this zone",
  scanner_off: "The check-in app is switched off for this project",
  qr_off: "Scanning codes is switched off for this event. Search for the guest instead",
  manual_off: "Checking in without a scan is switched off for this event. Scan the ticket's code",
  kiosk_off: "The kiosk is switched off for this event",
  kiosk_checkin_off: "Checking in at the kiosk is switched off",
  self_off: "Self check-in is switched off for this event",
  door_off: "Door sales are switched off for this event",
  check_id: "A member of staff has to see this guest's ID",
  code_not_allowed: "Your access code can't do this",
  place_needed: "Pick the gate or zone you're working at first",
  gate_not_allowed: "Your access code isn't for this gate",
  zone_not_allowed: "Your access code isn't for this zone",
};

// Reasons about the ticket itself. The rest are about the scanner or the place, so another device or gate may still admit it.
const TICKET_REASONS = new Set(["cancelled", "refunded", "waitlisted", "pending", "declined", "transferred"]);
export const ticketRefused = (reason) => TICKET_REASONS.has(reason);

// Shown beside a guest who was let in without a payment on record; staff follow it up, the door doesn't stop them.
export const PAYMENT_DUE = "No payment is on record for this guest. Please confirm payment with them.";

export function blockedMessage(reason, name) {
  const text = REASONS[reason] || "This ticket can't be admitted";
  return name && (ticketRefused(reason) || !REASONS[reason]) ? `${text}: ${name}` : text;
}

export function rowKey(row) {
  return row?.registrationId || row?.orderId || "";
}
