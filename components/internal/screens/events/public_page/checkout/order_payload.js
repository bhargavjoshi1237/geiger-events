export const seatKey = (seat, qid) => `${seat}:${qid}`;

export const isTicketAnswerBlank = (v) =>
  v === undefined ||
  v === "" ||
  v === false ||
  (Array.isArray(v) && v.length === 0);

export function buildSelections(offerings, selections) {
  return offerings
    .map((o) => {
      const sel = selections[o.id];
      const ids =
        o.selectionType === "single"
          ? sel
            ? [sel]
            : []
          : Array.isArray(sel)
            ? sel
            : [];
      const choices = ids
        .map((id) => o.options.find((x) => x.id === id))
        .filter(Boolean)
        .map((opt) => ({ label: opt.label, price: Number(opt.price) || 0 }));
      return choices.length
        ? { offering: o.name, type: o.selectionType, choices }
        : null;
    })
    .filter(Boolean);
}

export function buildAttendees(isGroup, qty, attendees) {
  return isGroup
    ? Array.from({ length: qty }, (_, i) => ({
        name: (attendees[i]?.name || "").trim(),
        email: (attendees[i]?.email || "").trim(),
      }))
    : null;
}

// Which places in the order each ticket covers: [{ ticket, places }], a place being its position in the order.
// `lines` is only set when the order mixes tickets; otherwise `ticket` covers every place.
export function placesByTicket({ qty, ticket, lines = null, seatIds = [], tickets = [] }) {
  if (!lines) return ticket ? [{ ticket, places: Array.from({ length: qty }, (_, i) => i) }] : [];
  const position = new Map(seatIds.map((id, i) => [id, i]));
  return lines
    .map((line) => ({
      ticket: tickets.find((t) => String(t.id) === String(line.ticketId)),
      places: line.seatIds.map((id) => position.get(id)).sort((a, b) => a - b),
    }))
    .filter((entry) => entry.ticket);
}

// The places that have something to answer, in order: [{ place, ticket, questions }]. Questions belong to a ticket's type.
export function questionForms(byTicket, questionsByType) {
  return byTicket
    .flatMap(({ ticket, places }) => {
      const questions = questionsByType[ticket.ticketTypeId] || [];
      return questions.length ? places.map((place) => ({ place, ticket, questions })) : [];
    })
    .sort((a, b) => a.place - b.place);
}

// The answers to save, one entry per ticket because they're saved a ticket type at a time: [{ ticket, answers }].
export function buildTicketAnswers(forms, ticketAnswers) {
  const byTicket = new Map();
  for (const { place, ticket, questions } of forms) {
    for (const q of questions) {
      const value = ticketAnswers[seatKey(place, q.id)];
      if (isTicketAnswerBlank(value)) continue;
      if (!byTicket.has(ticket)) byTicket.set(ticket, []);
      byTicket.get(ticket).push({ questionId: q.id, seatIndex: place, value });
    }
  }
  return [...byTicket].map(([ticket, answers]) => ({ ticket, answers }));
}

// "2 × Adult". A mixed order's name already counts its tickets ("2 × Adult, 1 × Child"), so it stays as it is.
export const countedName = (qty, name) => (/^\d+ × .+, \d+ × /.test(name || "") ? name : `${qty} × ${name}`);

// Whether checkout refused something the buyer can only change on the map. `countOnMap` is for orders whose quantity is the seats picked there.
export function refusedSeats(status, message, { countOnMap = false } = {}) {
  if (status !== 409) return false;
  return /\bseats?\b/i.test(message || "") || (countOnMap && /enough tickets|this wave|different time slots/i.test(message || ""));
}
