import { aspectRatio, isInside } from "./geometry.js";
import { clearOf, isTraced, nameSpot, tracedOutline } from "./traced.js";

// The shapes a finished venue plan is drawn with. Everything here is in canvas units (100 tall) unless it says pixels.

const TURN = 2;

function boxOf(section, ar) {
  const width = (Number(section.width) || 0) * ar;
  const height = Number(section.height) || 0;
  const angle = ((Number(section.rotation) || 0) * Math.PI) / 180;
  return {
    cx: (Number(section.x) || 0) * ar + width / 2,
    cy: (Number(section.y) || 0) + height / 2,
    width,
    height,
    // The way along a row, from its left end to its right.
    along: [Math.cos(angle), Math.sin(angle)],
    rotation: Number(section.rotation) || 0,
  };
}

// Front left, front right, back right, back left.
function cornersOf({ cx, cy, width, height, along: [ux, uy] }) {
  const at = (x, y) => [cx + ux * x - uy * y, cy + uy * x + ux * y];
  const [w, h] = [width / 2, height / 2];
  return [at(-w, -h), at(w, -h), at(w, h), at(-w, h)];
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const turnBetween = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

// The block whose left side meets this one's right side, if one is close enough to share an aisle with it.
function neighbourOf(i, boxes, corners) {
  let best = null;
  for (let j = 0; j < boxes.length; j += 1) {
    if (j === i || turnBetween(boxes[i].rotation, boxes[j].rotation) > 60) continue;
    const front = distance(corners[i][1], corners[j][0]);
    const back = distance(corners[i][2], corners[j][3]);
    const reach = Math.min(boxes[i].width, boxes[j].width);
    // The front corners say whether two blocks are neighbours; behind them a sharp turn opens a wide wedge.
    if (front > reach * 0.6 || back > reach * 1.4) continue;
    if (!best || front + back < best.apart) best = { j, apart: front + back };
  }
  return best;
}

// Moves a corner out to the middle of the aisle, short of it by half the gap; never inwards, where the chairs are.
function reachOut(from, to, outward, gap) {
  const apart = distance(from, to);
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (apart <= gap || dx * outward[0] + dy * outward[1] <= 0) return from;
  const step = (apart - gap) / 2 / apart;
  return [from[0] + dx * step, from[1] + dy * step];
}

// The tightest shape round these points, clockwise on screen.
export function wrap(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

// Each section's shape, as corner points. Blocks that curve round the venue widen to meet, leaving one even aisle between them.
// Blocks side by side in a straight line, such as tables, keep their own shape, and so does a section traced from the venue's plan.
export function sectionOutlines(all = [], aspect = 1, { gap = 0.55 } = {}) {
  const ar = aspectRatio(aspect);
  const traced = all.filter(isTraced);
  const sections = traced.length ? all.filter((section) => !isTraced(section)) : all;
  const boxes = sections.map((section) => boxOf(section, ar));
  const corners = boxes.map(cornersOf);

  const rightOf = boxes.map((_, i) => neighbourOf(i, boxes, corners));
  const closest = new Map();
  rightOf.forEach((hit, i) => {
    if (hit && (!closest.has(hit.j) || hit.apart < rightOf[closest.get(hit.j)].apart)) closest.set(hit.j, i);
  });
  const joints = [...closest].map(([j, i]) => [i, j]);

  const ring = boxes.map((_, i) => i);
  const root = (i) => (ring[i] === i ? i : (ring[i] = root(ring[i])));
  for (const [i, j] of joints) ring[root(i)] = root(j);
  const curved = new Set(joints.filter(([i, j]) => turnBetween(boxes[i].rotation, boxes[j].rotation) > TURN).map(([i]) => root(i)));

  const grown = corners.map(() => []);
  for (const [i, j] of joints) {
    if (!curved.has(root(i))) continue;
    const [ux, uy] = boxes[i].along;
    const [vx, vy] = boxes[j].along;
    for (const [mine, theirs] of [[1, 0], [2, 3]]) {
      grown[i].push(reachOut(corners[i][mine], corners[j][theirs], [ux, uy], gap));
      grown[j].push(reachOut(corners[j][theirs], corners[i][mine], [-vx, -vy], gap));
    }
  }
  // Its own box stays inside the shape, so growing never leaves a chair out.
  return new Map([
    ...sections.map((section, i) => [section.id, grown[i].length ? wrap([...corners[i], ...grown[i]]) : corners[i]]),
    ...traced.map((section) => [section.id, tracedOutline(section, ar)]),
  ]);
}

// The same shape with its corners rounded, as points; works in any unit.
export function roundCorners(points, radius, steps = 4) {
  if (!(radius > 0)) return points;
  const out = [];
  points.forEach((corner, i) => {
    const before = points[(i + points.length - 1) % points.length];
    const after = points[(i + 1) % points.length];
    const cut = Math.min(radius, distance(corner, before) / 2, distance(corner, after) / 2);
    const towards = (to) => {
      const t = cut / (distance(corner, to) || 1);
      return [corner[0] + (to[0] - corner[0]) * t, corner[1] + (to[1] - corner[1]) * t];
    };
    const [a, b] = [towards(before), towards(after)];
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      out.push([a[0] * p + corner[0] * q + b[0] * r, a[1] * p + corner[1] * q + b[1] * r]);
    }
  });
  return out;
}

const OCTAGON = 0.2929;

// The stage, pitch or cage as corner points; a ring named an octagon has eight sides.
export function fieldOutline(field, aspect = 1) {
  const box = boxOf(field, aspectRatio(aspect));
  const { cx, cy, width, height, along: [ux, uy] } = box;
  const at = ([x, y]) => [cx + ux * x - uy * y, cy + uy * x + ux * y];
  const [a, b] = [width / 2, height / 2];
  if (field.shape === "ellipse") return Array.from({ length: 48 }, (_, i) => (i / 24) * Math.PI).map((t) => at([a * Math.cos(t), b * Math.sin(t)]));
  if (field.shape === "rink") return roundCorners(cornersOf(box), Math.min(a, b) * 0.6);
  if (field.shape !== "ring" || !/octagon/i.test(field.label || "")) return cornersOf(box);
  const cut = Math.min(width, height) * OCTAGON;
  return [[-a + cut, -b], [a - cut, -b], [a, -b + cut], [a, b - cut], [a - cut, b], [-a + cut, b], [-a, b - cut], [-a, -b + cut]].map(at);
}

const PLATFORM = 1.35;
const CLEAR_FLOOR = 0.3;

const apart = (a, b) =>
  a.some((p) => isInside(p, b)) || b.some((p) => isInside(p, a)) ? 0 : Math.min(...a.map((p) => clearOf(p, b)), ...b.map((p) => clearOf(p, a)));

// What everyone faces, as buyers see it: { points, platform }. A ring or cage stands on a platform with clear floor round it,
// so on a map where the front rows come right up to it, it's drawn smaller. Nothing else has a platform.
export function stageOf(field, outlines, aspect = 1) {
  if (!field || field.shape === "none" || !(Number(field.width) > 0)) return null;
  const points = fieldOutline(field, aspect);
  if (field.shape !== "ring") return { points, platform: null };
  const { left, top, width, height } = boundsOf([points]);
  const centre = [left + width / 2, top + height / 2];
  const sized = (scale) => points.map((p) => p.map((n, k) => centre[k] + (n - centre[k]) * scale));
  const blocks = [...outlines.values()];
  const reach = Math.min(width, height) / 2;
  let scale = 1;
  while (scale > 0.5 && blocks.some((block) => apart(sized(scale * PLATFORM), block) < reach * scale * CLEAR_FLOOR)) scale -= 0.02;
  return { points: sized(scale), platform: sized(scale * PLATFORM) };
}

// What's drawn round the seats, from the map's settings: the building, its suites, its walkways and their names. Saved in percent, like the rest of a map.
export function buildingOf(decor, aspect = 1) {
  const ar = aspectRatio(aspect);
  return {
    areas: (decor?.areas ?? []).filter((area) => area.shape?.length > 2).map(({ tone, shape }) => ({ tone, points: shape.map(([x, y]) => [x * ar, y]) })),
    words: (decor?.labels ?? []).map(({ x, y, ...word }) => ({ ...word, at: [x * ar, y] })),
  };
}

// The whole venue as SVG paths, for the small pictures of it: `box` is the viewBox, `pathById` and `spotById` are each section's shape and middle.
export function venuePicture({ sections = [], field = null, decor = null, aspect = 1 }) {
  const ar = aspectRatio(aspect);
  const outlines = sectionOutlines(sections, ar);
  const stage = stageOf(field, outlines, ar)?.points;
  const halls = buildingOf(decor, ar).areas.filter((area) => area.tone === "hall").map((area) => area.points);
  const bounds = boundsOf([...outlines.values(), ...halls, ...(stage ? [stage] : [])]);
  return {
    bounds,
    box: bounds ? [bounds.left, bounds.top, bounds.width, bounds.height].map((n) => n.toFixed(1)).join(" ") : "0 0 100 100",
    hall: pathOf(halls),
    stage: stage ? pathOf([stage]) : "",
    pathById: new Map([...outlines].map(([id, points]) => [id, pathOf([points])])),
    spotById: new Map(sections.map((section) => [section.id, nameSpot(section, ar)])),
  };
}

// The smallest upright box round every shape.
export function boundsOf(shapes) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of shapes.flat()) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return left < Infinity ? { left, top, width: right - left, height: bottom - top } : null;
}

// Every shape in one SVG path.
export const pathOf = (shapes) => shapes.map((points) => `M${points.map((p) => p.map((n) => n.toFixed(1)).join(" ")).join("L")}Z`).join("");

// Whether text of this size, kept upright, fits inside a box turned by `rotation`. All in one unit, usually pixels.
export function fitsUpright({ width, height, rotation }, textWidth, textHeight) {
  const angle = ((Number(rotation) || 0) * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  return textWidth * cos + textHeight * sin <= width && textWidth * sin + textHeight * cos <= height;
}

// How far `from` is, going `way`, from each edge of a shape it crosses.
export function crossings(from, way, points) {
  const out = [];
  points.forEach(([bx, by], i) => {
    const [ax, ay] = points[(i + points.length - 1) % points.length];
    const [ex, ey] = [bx - ax, by - ay];
    const across = way[0] * ey - way[1] * ex;
    if (Math.abs(across) < 1e-9) return;
    const [dx, dy] = [ax - from[0], ay - from[1]];
    const along = (dx * ey - dy * ex) / across;
    const at = (dx * way[1] - dy * way[0]) / across;
    if (along > 0 && at >= 0 && at <= 1) out.push(along);
  });
  return out;
}

// The room round a point inside a shape, for something centred on it: how wide and how tall it can be, on axes turned by `rotation`.
export function roomAround(from, points, rotation = 0) {
  const angle = ((Number(rotation) || 0) * Math.PI) / 180;
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  const reach = (x, y) => Math.min(Infinity, ...crossings(from, [x, y], points));
  const room = (x, y) => {
    const near = Math.min(reach(x, y), reach(-x, -y));
    return near < Infinity ? near * 2 : 0;
  };
  return { width: room(ux, uy), height: room(-uy, ux) };
}

// Both ends of every row, for its letter: the last chair, the `way` out from it, how far off the section's `edge` is, and how much
// `clear` floor there is past that before the next section.
export function rowEnds(seats = [], sections = [], outlines = new Map(), aspect = 1) {
  const ar = aspectRatio(aspect);
  const along = new Map(sections.map((section) => [section.id, boxOf(section, ar).along]));
  const rows = new Map();
  for (const seat of seats) {
    const way = along.get(seat.sectionId);
    if (!way || !seat.rowLabel) continue;
    const x = (Number(seat.x) || 0) * ar;
    const y = Number(seat.y) || 0;
    const at = x * way[0] + y * way[1];
    const key = `${seat.sectionId}::${seat.rowLabel}`;
    const row = rows.get(key);
    if (!row) rows.set(key, { sectionId: seat.sectionId, label: seat.rowLabel, way, first: { at, x, y }, last: { at, x, y } });
    else if (at < row.first.at) row.first = { at, x, y };
    else if (at > row.last.at) row.last = { at, x, y };
  }
  const others = [...outlines];
  return [...rows.values()].flatMap(({ sectionId, label, way, first, last }) =>
    [[first, way.map((n) => -n)], [last, way]].map(([{ x, y }, out]) => {
      const edge = Math.max(0, ...crossings([x, y], out, outlines.get(sectionId) ?? []));
      const next = others.flatMap(([id, points]) => (id === sectionId ? [] : crossings([x, y], out, points))).filter((far) => far > edge);
      return { label, x, y, way: out, edge, clear: Math.min(Infinity, ...next) - edge };
    }),
  );
}
