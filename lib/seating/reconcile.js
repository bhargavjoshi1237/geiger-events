import { generateSeats, rowLabels, rowSizes, seatLabels } from "./generate.js";
import { aspectRatio, boxToUnits, rotateUnits, round2, unitCentre } from "./geometry.js";
import { isTraced, onCanvas } from "./traced.js";

// Fits a section's existing chairs onto its edited grid, so an edit updates chairs in place instead of rebuilding them.
// Labels count as generated only when the chairs fill the section's grid and each has the label the saved scheme gives its place. All others are custom and are never rewritten.

// Chair positions are stored to two decimals, so anything closer than this is the same place.
const SAME_PLACE = 0.02;

const labelKey = (seat) => `${seat.rowLabel}|${seat.seatLabel}`;
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const samePlace = (a, b) => Math.abs(a.x - b.x) < SAME_PLACE && Math.abs(a.y - b.y) < SAME_PLACE;
const widest = (rows) => rows.reduce((max, row) => Math.max(max, row.length), 0);
const count = (n) => Math.max(0, Number(n) || 0);

const isEven = (sizes) => sizes.every((n) => n === sizes[0]);
const sameList = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

// The section's grid at given row sizes, whatever its kind: a GA zone can still hold the chairs it had when it was seated.
const gridOf = (section, layout, sizes, aspect) =>
  generateSeats(
    { ...section, kind: "seated", layout: { ...layout, rows: sizes.length, seatsPerRow: Math.max(0, ...sizes), rowCounts: sizes } },
    aspect,
  );

// Chairs grouped into rows as drawn: front to back, each row left to right.
function readRows(seats, section, aspect) {
  const ar = aspectRatio(aspect);
  const cx = (section.x + section.width / 2) * ar;
  const cy = section.y + section.height / 2;
  const byRow = new Map();
  for (const seat of seats) {
    const at = rotateUnits(seat.x * ar, seat.y, cx, cy, -(Number(section.rotation) || 0));
    if (!byRow.has(seat.rowLabel)) byRow.set(seat.rowLabel, []);
    byRow.get(seat.rowLabel).push({ seat, at });
  }
  return [...byRow.values()]
    .map((row) => {
      row.sort((a, b) => a.at.x - b.at.x || natural(a.seat.seatLabel, b.seat.seatLabel));
      // A curve pushes the ends of a row back, so rows are ordered by their middle chairs.
      const mid = (row.length - 1) / 2;
      const depth = Math.min(row[Math.floor(mid)].at.y, row[Math.ceil(mid)].at.y);
      return { depth, seats: row.map((r) => r.seat) };
    })
    .sort((a, b) => a.depth - b.depth || natural(a.seats[0].rowLabel, b.seats[0].rowLabel))
    .map((row) => row.seats);
}

function isCustom(rows, section, aspect) {
  const sizes = rows.map((row) => row.length);
  if (!isEven(sizes) && !sameList(sizes, rowSizes(section.layout))) return true;
  const grid = gridOf(section, section.layout, sizes, aspect);
  const places = new Map(grid.map((slot) => [labelKey(slot), slot]));
  const seats = rows.flat();
  if (seats.some((seat) => !places.has(labelKey(seat)))) return true;
  // The scheme's labels can sit in another order, such as right to left. Chairs that are off the grid entirely were left behind by an old edit, so their labels decide.
  const inPlace = seats.every((seat) => samePlace(seat, places.get(labelKey(seat))));
  return !inPlace && seats.every((seat, i) => samePlace(seat, grid[i]));
}

// Seats in each row as drawn, front to back, for a section whose rows aren't all in its layout.
export const drawnRowSizes = (seats, section, aspect = 1) => readRows(seats, section, aspect).map((row) => row.length);

export function hasCustomLabels(seats, section, aspect = 1) {
  return isCustom(readRows(seats, section, aspect), section, aspect);
}

// The label that continues a run: "11, 12" -> "13", "11, 9" -> "7", "B" -> "C".
function nextLabel(labels) {
  const used = new Set(labels);
  const last = labels.at(-1) ?? "";
  if (/^[A-Z]+$/i.test(last)) {
    let label = last;
    while (used.has(label)) label = rowLabels(2, "alpha", label)[1];
    return label;
  }
  const split = (label) => /^(.*?)(\d+)$/.exec(label ?? "") || [];
  const [, prefix = "", digits = ""] = split(last);
  const [, beforePrefix, beforeDigits] = split(labels.at(-2));
  const format = (n) => prefix + (digits.startsWith("0") ? String(n).padStart(digits.length, "0") : n);
  const step = beforePrefix === prefix ? Number(digits) - Number(beforeDigits) : 1;
  let n = Number(digits) + step;
  if (n >= 1 && !used.has(format(n))) return format(n);
  for (n = 1; used.has(format(n)); ) n += 1;
  return format(n);
}

// A traced section's chairs aren't on a grid, so they keep their places on its plan and go wherever the section goes.
function moveTraced(seats, before, after, aspect) {
  const ar = aspectRatio(aspect);
  const box = boxToUnits(before, ar);
  const centre = unitCentre(box);
  const place = onCanvas(after, ar);
  return seats.map((seat) => {
    const at = rotateUnits(seat.x * ar, seat.y, centre.x, centre.y, -(Number(before.rotation) || 0));
    const [x, y] = place([(at.x - box.x) / (box.width || 1), (at.y - box.y) / (box.height || 1)]);
    return { ...seat, x: round2(x / ar), y: round2(y) };
  });
}

// Works out what an edit from `before` to `after` does to a section's chairs.
// `update` holds every chair that stays, with its final labels and position; `add` the new ones; `remove` the ids to delete.
// `layout` is what to save with the section: chairs only go when the edit itself lowers a count, so it follows them otherwise.
// A new `layout.rowCounts` sets every row's size, on any section; the same number in each makes the section even again.
export function planSectionSeats(seats, before, after, aspect = 1) {
  if (isTraced(before)) return { update: moveTraced(seats, before, after, aspect), add: [], remove: [], layout: after.layout };
  const drawn = readRows(seats, before, aspect);
  const custom = isCustom(drawn, before, aspect);
  const keepsCount = (key) =>
    after.kind === "ga" || count(after.layout?.[key]) === count(before.layout?.[key]);
  // Rows of a generated section lost to a failed save come back; an uneven section never gains chairs from a move.
  const size = (key, have) => {
    if (!keepsCount(key)) return count(after.layout?.[key]);
    return custom || after.kind === "ga" ? have : Math.max(have, count(after.layout?.[key]));
  };

  const rows = size("rows", drawn.length);
  const kept = drawn.slice(0, rows);
  const listOf = (layout) => (Array.isArray(layout?.rowCounts) ? layout.rowCounts : []);
  const counted = after.kind !== "ga" && listOf(after.layout).length > 0;
  const recounted = counted && !sameList(listOf(after.layout), listOf(before.layout));
  const wanted = rowSizes({ ...after.layout, rows });
  let sizes;
  if (recounted) {
    sizes = wanted;
  } else if (counted && !custom) {
    // Rows the edit didn't touch keep any chairs they have beyond the saved count.
    sizes = wanted.map((n, r) => Math.max(n, kept[r]?.length ?? 0));
  } else if (!custom && !isEven(kept.map((row) => row.length))) {
    sizes = kept.map((row) => row.length);
  } else {
    sizes = Array(rows).fill(size("seatsPerRow", widest(custom && rows ? kept : drawn)));
  }
  const perRow = Math.max(0, ...sizes);
  // Custom rows are placed on the full grid below, each centred in it.
  const grid = gridOf(after, after.layout, custom ? Array(rows).fill(perRow) : sizes, aspect);

  const update = [];
  const add = [];
  const put = (seat, slot, labels) => {
    if (seat) update.push({ ...seat, ...labels, x: slot.x, y: slot.y });
    else add.push({ ...labels, x: slot.x, y: slot.y, kind: "standard", companionOf: null, active: true });
  };

  if (!custom) {
    // Chairs are matched by the label the old scheme gives each new place, then take the label the new scheme gives it.
    const byLabel = new Map(seats.map((seat) => [labelKey(seat), seat]));
    const named = gridOf(after, before.layout, sizes, aspect);
    grid.forEach((slot, i) => {
      put(byLabel.get(labelKey(named[i])), slot, { rowLabel: slot.rowLabel, seatLabel: slot.seatLabel });
    });
  } else if (grid.length) {
    // Full-width rows follow a new width, shorter rows keep their chairs, and every row sits centred as on import.
    const full = widest(kept);
    const lay = (row, r, rowLabel, labels, n) => {
      const offset = Math.floor((perRow - n) / 2);
      for (let i = 0; i < n; i += 1) {
        if (i >= labels.length) labels.push(nextLabel(labels));
        put(row[i], grid[r * perRow + offset + i], { rowLabel, seatLabel: labels[i] });
      }
      return labels;
    };
    let template = seatLabels(perRow, after.layout?.numbering);
    const names = [];
    kept.forEach((row, r) => {
      const n = recounted ? sizes[r] : row.length === full ? perRow : Math.min(row.length, perRow);
      const labels = lay(row, r, row[0].rowLabel, row.map((seat) => seat.seatLabel), n).slice(0, n);
      if (n === perRow) template = labels;
      names.push(row[0].rowLabel);
    });
    for (let r = kept.length; r < rows; r += 1) {
      names.push(nextLabel(names));
      lay([], r, names[r], [...template], sizes[r]);
    }
  }

  const stays = new Set(update.map((seat) => seat.id));
  const layout = { ...after.layout, rows, seatsPerRow: perRow };
  delete layout.rowCounts;
  // Custom rows are read from the chairs, so only a generated section saves its row sizes.
  if (!custom && !isEven(sizes)) layout.rowCounts = sizes;
  return {
    update: update.map((seat) =>
      seat.companionOf && !stays.has(seat.companionOf) ? { ...seat, companionOf: null } : seat,
    ),
    add,
    remove: seats.filter((seat) => !stays.has(seat.id)).map((seat) => seat.id),
    layout: after.kind === "ga" ? after.layout : layout,
  };
}
