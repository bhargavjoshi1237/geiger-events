import { aspectRatio, boxToUnits, isInside, rotateUnits, unitCentre } from "./geometry.js";

// A section drawn from the venue's own plan keeps its real shape in `layout.plan`. Every point is a fraction of the section's box, [across a
// row, front to back], so the shape moves, turns and stretches with the box:
//   shape        its outline
//   front, back  the lines its first and last rows follow; the rows between them blend from one to the other
//   cuts         walkways inside it, where there are no chairs
//   pitch        the space between two chairs, as a fraction of the box's width
//   lines        its rows exactly, from the front, when the plan shows every chair: [first chair across, how far back, how many].
//                With these, front, back and cuts aren't needed
//   label        where its name goes
//   seats        how many chairs it was drawn with
export const isTraced = (section) => (section?.layout?.plan?.shape?.length ?? 0) > 2;

// Turns a point of the plan into canvas units.
export function onCanvas(section, aspect) {
  const box = boxToUnits(section, aspectRatio(aspect));
  const centre = unitCentre(box);
  return ([u, v]) => {
    const { x, y } = rotateUnits(box.x + u * box.width, box.y + v * box.height, centre.x, centre.y, section.rotation);
    return [x, y];
  };
}

export const tracedOutline = (section, aspect) => section.layout.plan.shape.map(onCanvas(section, aspect));

// Where a section's name goes: the middle of its box, unless its plan says otherwise.
export const nameSpot = (section, aspect) => onCanvas(section, aspect)(section.layout?.plan?.label ?? [0.5, 0.5]);

// How far down a line is at `u`; past its ends it carries on the way it was going.
function depthAt(line, u) {
  let i = 1;
  while (i < line.length - 1 && u > line[i][0]) i += 1;
  const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
  return ay + ((by - ay) * (u - ax)) / (bx - ax || 1);
}

// How far a point is from the nearest edge of a shape.
export function clearOf([x, y], points) {
  let nearest = Infinity;
  points.forEach(([bx, by], i) => {
    const [ax, ay] = points[(i + points.length - 1) % points.length];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  });
  return nearest;
}

const STEPS = 240;

// The chairs of a traced section in canvas units, a list for each row from the front, each running across the row.
export function tracedRows(section, aspect) {
  const { shape, front, back, cuts = [], pitch, lines } = section.layout.plan;
  if (lines) {
    const at = onCanvas(section, aspect);
    return lines.map(([u, v, count]) => Array.from({ length: count }, (_, i) => at([u + i * pitch, v])));
  }
  const rows = Math.max(0, Number(section.layout.rows) || 0);
  const { width, height } = boxToUnits(section, aspectRatio(aspect));
  const size = ([u, v]) => [u * width, v * height];
  const outline = shape.map(size);
  const walkways = cuts.map((cut) => cut.map(size));
  const gap = pitch * width;
  const place = onCanvas(section, aspect);
  if (!(gap > 0)) return [];

  return Array.from({ length: rows }, (_, r) => {
    const t = (r + 0.5) / rows;
    const path = Array.from({ length: STEPS + 1 }, (_, i) => {
      const u = i / STEPS;
      return size([u, depthAt(front, u) * (1 - t) + depthAt(back, u) * t]);
    });
    const along = [0];
    for (let i = 1; i <= STEPS; i += 1) along.push(along[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const at = (distance) => {
      let i = 1;
      while (i < STEPS && along[i] < distance) i += 1;
      const k = (distance - along[i - 1]) / (along[i] - along[i - 1] || 1);
      return [0, 1].map((n) => path[i - 1][n] + (path[i][n] - path[i - 1][n]) * k);
    };

    // The row is centred in the part of the line that has room for it.
    const fits = (p) => isInside(p, outline) && clearOf(p, outline) >= gap * 0.42;
    const room = along.filter((_, i) => fits(path[i]));
    if (!room.length) return [];
    const [from, to] = [room[0], room.at(-1)];
    const spaces = Math.floor((to - from) / gap + 0.02);
    const start = from + (to - from - spaces * gap) / 2;
    return Array.from({ length: spaces + 1 }, (_, i) => at(start + i * gap))
      .filter((p) => fits(p) && walkways.every((walk) => !isInside(p, walk) && clearOf(p, walk) >= gap * 0.42))
      .map(([x, y]) => place([x / width, y / height]));
  });
}
