import { rowLabels, rowSizes } from "../../../../lib/seating/generate.js";
import { drawnRowSizes, planSectionSeats } from "../../../../lib/seating/reconcile.js";

// What the section panel's boxes read and write: the seats in each row, and the aisles.

// A section's rows, front to back: [{ label, count }]. `saved` and `seats` are as last saved; `section` can have changes on their way.
export function sectionRows(section, saved, seats, aspect) {
  const drawn = drawnRowSizes(seats, saved, aspect);
  // Laying a section out again unchanged names its rows in the order they are drawn.
  const names = [...new Set(planSectionSeats(seats, saved, saved, aspect).update.map((seat) => seat.rowLabel))];
  const { layout } = section;
  const sizes = layout !== saved.layout && Array.isArray(layout.rowCounts) ? rowSizes(layout) : drawn;
  const spare = rowLabels(sizes.length, layout.rowLabels, layout.rowLabelStart);
  return sizes.map((count, i) => ({ label: names[i] ?? spare[i], count }));
}

export const isUneven = (rows) => rows.some((row) => row.count !== rows[0].count);

// The whole list with one row changed. A row keeps at least one seat; rows are taken away with the Rows box.
export function withRow(rows, index, text) {
  const n = Math.floor(Number(text));
  if (!(n >= 1) || n === rows[index]?.count) return null;
  return rows.map((row, i) => (i === index ? n : row.count));
}

// The same number in every row, which is how a section is made even again.
export const evenRows = (rows) => rows.map(() => Math.max(...rows.map((row) => row.count)));

// "4, 8" -> [4, 8]; spaces and stray separators are fine.
export const parseAisles = (text) =>
  String(text || "")
    .split(/[,\s]+/)
    .map((part) => Number.parseInt(part, 10))
    .filter((n) => n > 0);
