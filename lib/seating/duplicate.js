import { rowLabels } from "./generate.js";
import { round2 } from "./geometry.js";

// Copies of sections, with their chairs, for the seat map editor.

const GAP = 2;
const EDGE = 100;

// "Section A" -> "Section B", "Section 9" -> "Section 10", "Balcony" -> "Balcony 2": the next name along that isn't taken.
export function nextSectionName(name, taken) {
  const used = new Set([...taken].map((n) => String(n).trim().toLowerCase()));
  const base = String(name || "").trim() || "Section";
  const [, stem = "", end = ""] = base.match(/^(|.*[\s\-.])([A-Za-z]{1,2}|\d+)$/) || [];
  const number = /^\d+$/.test(end);
  // Two letters are only a label in capitals ("AB"), so "Box of" doesn't become "Box og".
  const letter = !number && end && (end.length === 1 || end === end.toUpperCase());
  const next = (i) => {
    if (number) return `${stem}${String(Number(end) + i).padStart(end.length, "0")}`;
    if (!letter) return `${base} ${i + 1}`;
    const label = rowLabels(i + 1, "alpha", end.toUpperCase()).at(-1);
    return `${stem}${end === end.toUpperCase() ? label : label.toLowerCase()}`;
  };
  for (let i = 1; ; i += 1) if (!used.has(next(i).toLowerCase())) return next(i);
}

// How far to shift a group of sections so the copy sits beside it: right, then below, then a little across when neither fits.
export function copyOffset(sections) {
  const left = Math.min(...sections.map((s) => s.x));
  const right = Math.max(...sections.map((s) => s.x + s.width));
  const top = Math.min(...sections.map((s) => s.y));
  const bottom = Math.max(...sections.map((s) => s.y + s.height));
  if (right + GAP + (right - left) <= EDGE) return { dx: round2(right - left + GAP), dy: 0 };
  if (bottom + GAP + (bottom - top) <= EDGE) return { dx: 0, dy: round2(bottom - top + GAP) };
  return { dx: left > GAP * 2 ? -GAP * 2 : GAP * 2, dy: 0 };
}

// Chairs for copied sections, with pairs pointing at each other's copies. `sectionIds` maps each section to its copy.
function copyChairs(seats, sectionIds, newId) {
  const chairs = seats.filter((s) => sectionIds.has(s.sectionId));
  const seatIds = new Map(chairs.map((s) => [s.id, newId()]));
  return chairs.map((s) => ({ ...s, id: seatIds.get(s.id), sectionId: sectionIds.get(s.sectionId), companionOf: seatIds.get(s.companionOf) ?? null }));
}

// New sections with their own chairs, one per section given. Chair types, notes and pairs come along; the photo of the view doesn't.
export function duplicateSections(picked, seats, all, newId = () => crypto.randomUUID()) {
  const { dx, dy } = copyOffset(picked);
  const names = all.map((s) => s.name);
  const move = (item) => ({ ...item, x: round2(item.x + dx), y: round2(item.y + dy) });
  let order = Math.max(-1, ...all.map((s) => s.sortOrder));

  const sectionIds = new Map();
  const sections = picked.map((section) => {
    const id = newId();
    sectionIds.set(section.id, id);
    const name = nextSectionName(section.name, names);
    names.push(name);
    order += 1;
    return { ...move(section), id, name, sortOrder: order, viewUrl: "", viewPath: "" };
  });

  return { sections, seats: copyChairs(seats, sectionIds, newId).map(move) };
}

// Everything on a map as it is, with new ids, for a new map. The photos of the view stay with the first one, since each file has one owner.
export function copyMap(sections, seats, seatMapId, newId = () => crypto.randomUUID()) {
  const sectionIds = new Map(sections.map((s) => [s.id, newId()]));
  return {
    sections: sections.map((s) => ({ ...s, id: sectionIds.get(s.id), seatMapId, viewUrl: "", viewPath: "" })),
    seats: copyChairs(seats, sectionIds, newId).map((s) => ({ ...s, seatMapId })),
  };
}
