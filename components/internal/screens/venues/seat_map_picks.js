import { rotateUnits, round2 } from "../../../../lib/seating/geometry.js";

// Choosing and moving things on the seat map editor's floor. Positions are percent of the floor; `ar` is its width over its height.

const FLOOR = 100;

export const union = (ids, more) => [...new Set([...ids, ...more])];
export const toggle = (ids, id) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]);

// A section's box in percent of the window the canvas is drawing, so the box sits exactly on the block painted under it.
export function boxInWindow(section, view, ar) {
  if (!view?.spanX || !view?.spanY) return null;
  return {
    left: ((section.x * ar - view.xMin) / view.spanX) * 100,
    top: ((section.y - view.yMin) / view.spanY) * 100,
    width: ((section.width * ar) / view.spanX) * 100,
    height: (section.height / view.spanY) * 100,
  };
}

// The box between two points, whichever way it was dragged.
export const boxBetween = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

// Corners in canvas units, where turning keeps its shape.
function corners(box, ar) {
  const cx = (box.x + box.width / 2) * ar;
  const cy = box.y + box.height / 2;
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([right, down]) =>
    rotateUnits((box.x + box.width * right) * ar, box.y + box.height * down, cx, cy, box.rotation),
  );
}

const spanAlong = (points, x, y) => {
  const along = points.map((p) => p.x * x + p.y * y);
  return [Math.min(...along), Math.max(...along)];
};

// Whether a drawn box touches a section, turned or not: they miss each other when there is a direction with a gap between them.
export function touches(section, box, ar) {
  const [a, b] = [corners(section, ar), corners(box, ar)];
  const { x, y } = rotateUnits(1, 0, 0, 0, section.rotation);
  return [[1, 0], [0, 1], [x, y], [-y, x]].every(([dx, dy]) => {
    const [a0, a1] = spanAlong(a, dx, dy);
    const [b0, b1] = spanAlong(b, dx, dy);
    return a0 <= b1 && b0 <= a1;
  });
}

const contains = (section, point, ar) => touches(section, { ...point, width: 0, height: 0 }, ar);

// Whether a drawn box is choosing chairs of the chosen section rather than sections.
export function picksChairs({ one, from, touched, chairsShown, ar }) {
  if (!one || one.kind === "ga") return false;
  if (touched.length && touched.every((id) => id === one.id)) return true;
  return chairsShown && contains(one, from, ar);
}

// Keeps a shift inside its limits. Something already over an edge can stay or come back, and something too big for the floor can still slide.
const hold = (shift, low, high) => Math.min(Math.max(shift, Math.min(0, low, high)), Math.max(0, low, high));

// Patches that move sections together, all by the same amount, so none of them leaves the floor.
export function moveTogether(sections, dx, dy, ar) {
  const all = sections.flatMap((section) => corners(section, ar));
  const [left, right] = spanAlong(all, 1 / ar, 0);
  const [top, bottom] = spanAlong(all, 0, 1);
  const x = round2(hold(dx, -left, FLOOR - right));
  const y = round2(hold(dy, -top, FLOOR - bottom));
  return sections.map((section) => ({ id: section.id, patch: { x: round2(section.x + x), y: round2(section.y + y) } }));
}

// How far to push a span back onto the floor; one too long for it stays where it is.
const pushIn = (low, high) => (high - low > FLOOR ? 0 : low < 0 ? -low : high > FLOOR ? FLOOR - high : 0);

// Patches that turn sections together around the middle of the group, like turning a printed plan.
export function turnTogether(sections, degrees, ar) {
  const all = sections.flatMap((section) => corners(section, ar));
  const [left, right] = spanAlong(all, 1, 0);
  const [top, bottom] = spanAlong(all, 0, 1);
  const turned = sections.map((section) => {
    const middle = rotateUnits((section.x + section.width / 2) * ar, section.y + section.height / 2, (left + right) / 2, (top + bottom) / 2, degrees);
    return {
      ...section,
      x: middle.x / ar - section.width / 2,
      y: middle.y - section.height / 2,
      rotation: round2((((Number(section.rotation) || 0) + degrees) % 360 + 360) % 360),
    };
  });
  const now = turned.flatMap((section) => corners(section, ar));
  const dx = pushIn(...spanAlong(now, 1 / ar, 0));
  const dy = pushIn(...spanAlong(now, 0, 1));
  return turned.map(({ id, x, y, rotation }) => ({ id, patch: { x: round2(x + dx), y: round2(y + dy), rotation } }));
}

const size = (n) => round2(Math.max(4, Math.min(FLOOR, n)));

export const resize = (section, dx, dy) => [
  { id: section.id, patch: { width: size(section.width + dx), height: size(section.height + dy) } },
];

// Whether patches leave their sections as they are, such as a drag that ended where it began.
export const changesNothing = (sections, patches) => {
  const byId = new Map(sections.map((s) => [s.id, s]));
  return patches.every(({ id, patch }) => Object.entries(patch).every(([key, value]) => byId.get(id)?.[key] === value));
};

// The one value every item has, or null when they differ.
export const sharedValue = (items, key) => (items.length && items.every((item) => item[key] === items[0][key]) ? items[0][key] : null);
