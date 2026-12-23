import { aspectRatio } from "./geometry.js";
import { ACCESSIBLE_KINDS, orderRow } from "./offers.js";

// "No lone seats": a choice may not leave one empty chair on its own when a better one of the same size exists.

// Chairs further apart than this many usual gaps have an aisle, or a missing chair, between them.
const AISLE = 1.6;

// The row split wherever people couldn't sit side by side, in order across the row.
export function rowBlocks(rowSeats, section, aspect = 1) {
  const ar = aspectRatio(aspect);
  const ordered = orderRow(rowSeats, section, ar);
  const gaps = ordered.slice(1).map((seat, i) =>
    Math.hypot(((Number(seat.x) || 0) - (Number(ordered[i].x) || 0)) * ar, (Number(seat.y) || 0) - (Number(ordered[i].y) || 0)),
  );
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)] || 0;
  const blocks = ordered.length ? [[ordered[0]]] : [];
  gaps.forEach((gap, i) => {
    if (usual > 0 && gap > usual * AISLE) blocks.push([]);
    blocks.at(-1).push(ordered[i + 1]);
  });
  return blocks;
}

// The chairs left alone in a run of free ones once `taken(i)` go. Accessible spaces may stand alone.
function leftAlone(run, taken) {
  return run.filter(
    (seat, i) =>
      !taken(i) &&
      !ACCESSIBLE_KINDS.has(seat.kind) &&
      (i === 0 || taken(i - 1)) &&
      (i === run.length - 1 || taken(i + 1)),
  );
}

// The chairs this choice would strand in one run, or none when every block of that size there strands one.
export function strandedInRun(run, chosen) {
  const size = run.filter((seat) => chosen.has(seat.id)).length;
  if (!size || run.length === size) return [];
  const alone = leftAlone(run, (i) => chosen.has(run[i].id));
  if (!alone.length) return [];
  for (let at = 0; at + size <= run.length; at += 1) {
    if (!leftAlone(run, (i) => i >= at && i < at + size).length) return alone;
  }
  return [];
}

// Every chair a choice would strand. `seats` holds at least the whole rows of the choice; `isOpen(seat)` says whether someone else could still buy it.
export function strandedSeats({ seats, sections, chosenIds, isOpen, aspect = 1 }) {
  const chosen = new Set(chosenIds);
  const sectionById = new Map((sections || []).map((s) => [s.id, s]));
  const rows = new Map();
  for (const seat of seats || []) {
    const key = `${seat.sectionId}::${seat.rowLabel}`;
    if (rows.has(key)) rows.get(key).push(seat);
    else rows.set(key, [seat]);
  }
  const stranded = [];
  for (const row of rows.values()) {
    if (!row.some((seat) => chosen.has(seat.id))) continue;
    for (const block of rowBlocks(row, sectionById.get(row[0].sectionId), aspect)) {
      let run = [];
      const flush = () => {
        stranded.push(...strandedInRun(run, chosen));
        run = [];
      };
      for (const seat of block) {
        if (chosen.has(seat.id) || isOpen(seat)) run.push(seat);
        else flush();
      }
      flush();
    }
  }
  return stranded;
}

// What the buyer reads, or "" when nothing is stranded.
export function strandedMessage(stranded) {
  if (!stranded?.length) return "";
  const [first] = stranded;
  return stranded.length === 1
    ? `That would leave row ${first.rowLabel} seat ${first.seatLabel} on its own. Please move along one, or pick another spot.`
    : "That would leave single seats on their own. Please pick seats next to each other.";
}
