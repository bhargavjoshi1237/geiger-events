// Turns a choice of seats into sections, rows and single seats, so painting a stand doesn't send thousands of ids.

const natural = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true });

export const rowKeyOf = (seat) => `${seat.sectionId}::${seat.rowLabel ?? ""}`;

// The map's seats by id, section and row, each in reading order.
export function buildSeatIndex({ sections = [], seats = [] } = {}) {
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const seatById = new Map();
  const rowByKey = new Map();
  const seatsBySection = new Map();
  const rowsBySection = new Map();
  for (const seat of seats) {
    if (!sectionById.has(seat.sectionId)) continue;
    seatById.set(seat.id, seat);
    if (!seatsBySection.has(seat.sectionId)) seatsBySection.set(seat.sectionId, []);
    seatsBySection.get(seat.sectionId).push(seat);
    const key = rowKeyOf(seat);
    if (!rowByKey.has(key)) {
      const row = { key, sectionId: seat.sectionId, rowLabel: seat.rowLabel, seats: [] };
      rowByKey.set(key, row);
      if (!rowsBySection.has(seat.sectionId)) rowsBySection.set(seat.sectionId, []);
      rowsBySection.get(seat.sectionId).push(row);
    }
    rowByKey.get(key).seats.push(seat);
  }
  for (const rows of rowsBySection.values()) rows.sort((a, b) => natural(a.rowLabel, b.rowLabel));
  for (const row of rowByKey.values()) row.seats.sort((a, b) => natural(a.seatLabel, b.seatLabel));
  return { sections, sectionById, seatById, seatsBySection, rowsBySection, rowByKey };
}

// "Orchestra F12", or "Orchestra 4-12" when the row is a number too.
export function seatName(index, seat) {
  if (!seat) return "";
  const row = String(seat.rowLabel ?? "");
  const place = `${row}${/\d$/.test(row) ? "-" : ""}${seat.seatLabel ?? ""}`;
  return [index.sectionById.get(seat.sectionId)?.name, place].filter(Boolean).join(" ");
}

export function addSeats(chosen, seats) {
  const next = new Set(chosen);
  for (const seat of seats) next.add(seat.id);
  return next;
}

export const hasAll = (chosen, seats) => seats.length > 0 && seats.every((seat) => chosen.has(seat.id));

// Adds the seats, or takes them out when all of them were already chosen.
export function toggleSeats(chosen, seats) {
  if (!hasAll(chosen, seats)) return addSeats(chosen, seats);
  const next = new Set(chosen);
  for (const seat of seats) next.delete(seat.id);
  return next;
}

export function wholeRows(index, chosen) {
  const rows = new Set();
  for (const id of chosen) {
    const seat = index.seatById.get(id);
    if (seat) rows.add(rowKeyOf(seat));
  }
  return addSeats(chosen, [...rows].flatMap((key) => index.rowByKey.get(key).seats));
}

// The fewest places that cover exactly these seats: { sectionIds, rows: [{ sectionId, rowLabel }], seatIds }.
export function selectionTargets(index, chosen) {
  const bySection = new Map();
  for (const id of chosen) {
    const seat = index.seatById.get(id);
    if (!seat) continue;
    if (!bySection.has(seat.sectionId)) bySection.set(seat.sectionId, []);
    bySection.get(seat.sectionId).push(seat);
  }
  const targets = { sectionIds: [], rows: [], seatIds: [] };
  for (const [sectionId, seats] of bySection) {
    if (seats.length === index.seatsBySection.get(sectionId).length) targets.sectionIds.push(sectionId);
    else addRowTargets(index, seats, targets);
  }
  return targets;
}

function addRowTargets(index, seats, targets) {
  const byRow = new Map();
  for (const seat of seats) {
    const key = rowKeyOf(seat);
    if (!byRow.has(key)) byRow.set(key, []);
    byRow.get(key).push(seat);
  }
  for (const [key, some] of byRow) {
    const row = index.rowByKey.get(key);
    if (some.length === row.seats.length && row.rowLabel != null) targets.rows.push({ sectionId: row.sectionId, rowLabel: row.rowLabel });
    else targets.seatIds.push(...some.map((seat) => seat.id));
  }
}

// "Orchestra, Balcony row A and 3 more seats".
export function describeChoice(index, chosen) {
  const { sectionIds, rows, seatIds } = selectionTargets(index, chosen);
  const name = (id) => index.sectionById.get(id)?.name || "Section";
  const places = [...sectionIds.map(name), ...rows.map((row) => `${name(row.sectionId)} row ${row.rowLabel}`)];
  if (!places.length && seatIds.length === 1) return seatName(index, index.seatById.get(seatIds[0]));
  const parts = places.slice(0, 2);
  if (places.length > 2) parts.push(`${places.length - 2} more ${places.length === 3 ? "place" : "places"}`);
  if (seatIds.length) parts.push(`${seatIds.length} ${places.length ? "more " : ""}${seatIds.length === 1 ? "seat" : "seats"}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] || "";
}
