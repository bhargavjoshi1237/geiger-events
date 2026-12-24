// Price levels: which of the event's tickets each chair can be sold under.
// The nearest paint wins: the seat's own, then its row's, then its section's, then the ticket its section is mapped to.

const rowKey = (sectionId, rowLabel) => `${sectionId}::${rowLabel ?? ""}`;

export function eventLevels(seating) {
  return (Array.isArray(seating?.levels) ? seating.levels : [])
    .filter((level) => level?.id)
    .map((level) => ({
      id: String(level.id),
      name: level.name || "Price level",
      color: level.color || "#818cf8",
      ticketIds: [...new Set((Array.isArray(level.ticketIds) ? level.ticketIds : []).map(String))],
    }));
}

// Whether any price level offers this ticket, painted or not.
export const inAnyLevel = (seating, ticketId) =>
  ticketId != null && eventLevels(seating).some((level) => level.ticketIds.includes(String(ticketId)));

// `paint` is [{ sectionId, rowLabel, seatId, levelId }]; `seat` needs id (or seatId), sectionId and rowLabel.
// Paint left behind by a deleted level counts for nothing, so the seat falls back to the next paint out.
export function seatPricing({ seating, paint = [], tickets = null } = {}) {
  const levels = new Map(eventLevels(seating).map((level) => [level.id, level]));
  const sectionTiers = seating?.sectionTiers || {};
  const known = tickets ? new Set(tickets.map((t) => String(t.id))) : null;
  const bySeat = new Map();
  const byRow = new Map();
  const bySection = new Map();
  for (const mark of paint || []) {
    const level = levels.get(String(mark?.levelId));
    if (!level) continue;
    if (mark.seatId) bySeat.set(mark.seatId, level);
    else if (mark.rowLabel != null) byRow.set(rowKey(mark.sectionId, mark.rowLabel), level);
    else bySection.set(mark.sectionId, level);
  }

  const levelOf = (seat) =>
    bySeat.get(seat?.id ?? seat?.seatId) || byRow.get(rowKey(seat?.sectionId, seat?.rowLabel)) || bySection.get(seat?.sectionId) || null;

  // The tickets a chair can be sold under, in the order the level lists them; none means it isn't on sale.
  const ticketIdsOf = (seat) => {
    const level = levelOf(seat);
    const plain = sectionTiers[seat?.sectionId];
    const ids = level ? level.ticketIds : plain == null || plain === "" ? [] : [String(plain)];
    return known ? ids.filter((id) => known.has(id)) : ids;
  };

  return { levels: [...levels.values()], levelOf, ticketIdsOf };
}
