import { createHash, createSign } from "node:crypto";

import { eventStartsAt } from "../../events/event_moment.js";

// What a ticket says in Apple Wallet and Google Wallet. Pure.

const text = (value, max = 120) => String(value ?? "").trim().slice(0, max);

// `order` is a portal order; the code in the pass is the one the door scans on the emailed ticket.
export function walletTicket(order) {
  const startsAt = eventStartsAt({ date: order.eventDate, time: order.eventTime, timezone: order.timezone });
  return {
    orderId: order.id,
    eventId: order.eventId,
    code: order.orderCode,
    holder: text(order.buyerName),
    eventName: text(order.eventName) || "Event",
    organizer: text(order.organizer) || "Geiger Events",
    ticket: text(`${order.ticket || "Admission"}${order.quantity > 1 ? ` × ${order.quantity}` : ""}`),
    seat: text(order.seatLabel),
    venue: text(order.venue),
    address: text([order.address, order.city].filter(Boolean).join(", "), 200),
    startsAt: startsAt ? startsAt.toISOString() : null,
    // A date without a time shouldn't be announced as midnight.
    timed: Boolean(startsAt && order.eventTime),
    timezone: order.timezone || "",
  };
}

const field = (key, label, value, extra = {}) => (value ? [{ key, label, value, ...extra }] : []);

export function applePass(ticket, { passTypeId, teamId }) {
  return {
    formatVersion: 1,
    passTypeIdentifier: passTypeId,
    teamIdentifier: teamId,
    serialNumber: ticket.orderId,
    organizationName: ticket.organizer,
    description: `Ticket for ${ticket.eventName}`,
    foregroundColor: "rgb(255,255,255)",
    labelColor: "rgb(170,170,170)",
    backgroundColor: "rgb(17,17,17)",
    ...(ticket.timed ? { relevantDate: ticket.startsAt } : {}),
    barcodes: [{ format: "PKBarcodeFormatQR", message: ticket.orderId, messageEncoding: "iso-8859-1", altText: ticket.code }],
    eventTicket: {
      primaryFields: [{ key: "event", label: "EVENT", value: ticket.eventName }],
      secondaryFields: [
        ...field("when", "WHEN", ticket.startsAt, { dateStyle: "PKDateStyleMedium", timeStyle: ticket.timed ? "PKDateStyleShort" : "PKDateStyleNone", ...(ticket.timed ? {} : { ignoresTimeZone: true }) }),
        ...field("where", "WHERE", ticket.venue),
      ],
      auxiliaryFields: [...field("ticket", "TICKET", ticket.ticket), ...field("seat", "SEAT", ticket.seat), ...field("name", "NAME", ticket.holder)],
      backFields: [...field("address", "Address", ticket.address), ...field("order", "Order", ticket.code)],
    },
  };
}

// The list of file hashes Apple signs. `files` is [{ name, data }].
export const manifestOf = (files) => Object.fromEntries(files.map((f) => [f.name, createHash("sha1").update(f.data).digest("hex")]));

const localized = (value) => ({ defaultValue: { language: "en-US", value } });

export function googlePayload(ticket, issuerId) {
  const classId = `${issuerId}.event_${ticket.eventId}`;
  return {
    eventTicketClasses: [{
      id: classId,
      issuerName: ticket.organizer,
      reviewStatus: "UNDER_REVIEW",
      eventName: localized(ticket.eventName),
      // Google takes a venue only with both a name and an address.
      ...(ticket.venue && ticket.address ? { venue: { name: localized(ticket.venue), address: localized(ticket.address) } } : {}),
      ...(ticket.timed ? { dateTime: { start: ticket.startsAt } } : {}),
    }],
    eventTicketObjects: [{
      id: `${issuerId}.order_${ticket.orderId}`,
      classId,
      state: "ACTIVE",
      barcode: { type: "QR_CODE", value: ticket.orderId, alternateText: ticket.code },
      ticketNumber: ticket.code,
      ticketType: localized(ticket.ticket),
      ...(ticket.holder ? { ticketHolderName: ticket.holder } : {}),
      ...(ticket.seat ? { seatInfo: { seat: localized(ticket.seat) } } : {}),
    }],
  };
}

const base64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

// The "Save to Google Wallet" link: the ticket itself, signed by the service account.
export function googleSaveUrl(ticket, { issuerId, email, key }, now = new Date()) {
  const claims = { iss: email, aud: "google", typ: "savetowallet", iat: Math.floor(now.getTime() / 1000), payload: googlePayload(ticket, issuerId) };
  const body = `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url(claims)}`;
  return `https://pay.google.com/gp/v/save/${body}.${createSign("sha256").update(body).sign(key).toString("base64url")}`;
}
