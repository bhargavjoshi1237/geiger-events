import { aspectRatio, isInside } from "./geometry.js";
import { boundsOf, buildingOf, crossings, sectionOutlines, stageOf, wrap } from "./outline.js";
import { placeKind, placeName } from "./places.js";
import { measureSeatPitch } from "./viewport.js";

// The view from a seat, worked out from the flat map: how big things really are, how high each tier stands, and what's in the middle.
// It's a likeness, not a survey. Everything comes out in metres round what the seats face, with x and z along the floor and y up.

const CHAIR = 0.5; // between the middles of two chairs side by side
const ROW = 0.75; // between two rows
const EYES = 1.2; // a seated person's eyes above their row's floor
const FIRST_STEP = 1; // how far an arena's front row stands above its floor
const TIER_GAP = 2.6; // between the top of one tier and the front of the next

// How steeply each tier rises: arenas number their tiers in hundreds, and climb faster than a theatre's stalls.
const ARENA_SLOPES = [0, 20, 28, 33];
const HALL_SLOPES = [0, 8, 24, 30];
const slopeOf = (slopes, level) => Math.tan((slopes[Math.min(level, slopes.length - 1)] * Math.PI) / 180);

const HUNDREDS = /(?:^|\D)([1-9])\d\d(?!\d)/;
const FLAT_NAME = /\b(floor|pit|ringside|cageside|courtside|field|lawn|tables?)\b/i;
const HIGH_NAME = /\b(balcony|balconies|upper|gallery|circle|mezzanine|terrace|loge|gods)\b/i;

// The heights an organiser can give a section, when the one worked out for it is wrong. Saved in the section's layout as `level`.
export const SEAT_LEVELS = [
  { value: 0, label: "Floor, no steps" },
  { value: 1, label: "First tier" },
  { value: 2, label: "Second tier" },
  { value: 3, label: "Third tier" },
];

const PLACE_SHAPES = { "second-stage": "stage", catwalk: "runway", screen: "screen", "dj-booth": "booth" };
const SHAPE_NAMES = { stage: "Stage", pitch: "Pitch", court: "Court", rink: "Rink", ring: "Ring", runway: "Runway", floor: "Floor" };
const hasField = (field) => Boolean(field) && field.shape !== "none" && Number(field.width) > 0;

// What seats can look at: whatever is in the middle of the map, and any stage or screen placed on it.
export function focusChoices({ field = null, places = [] } = {}) {
  return [
    ...(hasField(field) ? [{ id: "field", label: field.label || SHAPE_NAMES[field.shape] || "Centre" }] : []),
    ...places.filter((place) => placeKind(place.kind)?.faced).map((place) => ({ id: place.id, label: placeName(place) })),
  ];
}

const mean = (list) => list.reduce((sum, n) => sum + n, 0) / (list.length || 1);
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : 0);

// Each section's rows from the front, in canvas units, with the way along a row and the way back from what it faces.
function rowsOf(sections, seats, ar) {
  const bySection = new Map(
    sections.map((section) => {
      const angle = ((Number(section.rotation) || 0) * Math.PI) / 180;
      return [section.id, { section, along: [Math.cos(angle), Math.sin(angle)], back: [-Math.sin(angle), Math.cos(angle)], byLabel: new Map() }];
    }),
  );
  for (const seat of seats) {
    const block = bySection.get(seat.sectionId);
    if (!block) continue;
    const at = [(Number(seat.x) || 0) * ar, Number(seat.y) || 0];
    if (!block.byLabel.has(seat.rowLabel)) block.byLabel.set(seat.rowLabel, []);
    block.byLabel.get(seat.rowLabel).push({ id: seat.id, at });
  }
  const dot = ([x, y], [u, v]) => x * u + y * v;
  return [...bySection.values()]
    .filter((block) => block.byLabel.size)
    .map(({ section, along, back, byLabel }) => {
      const rows = [...byLabel.values()]
        .map((chairs) => ({ chairs: chairs.sort((a, b) => dot(a.at, along) - dot(b.at, along)), depth: mean(chairs.map((c) => dot(c.at, back))) }))
        .sort((a, b) => a.depth - b.depth);
      const gap = median(rows.slice(1).map((row, i) => row.depth - rows[i].depth).filter((n) => n > 1e-6));
      return { id: section.id, section, along, back, rows, gap };
    });
}

// Which sections stand between each one and what it faces: all of it nearer than the first row, and in the way of someone looking in.
function sectionsInFront(blocks, outlines, focus) {
  const inFront = new Map();
  for (const block of blocks) {
    const front = block.rows[0];
    const looks = [0, 0.25, 0.5, 0.75, 1].map((t) => front.chairs[Math.floor(t * (front.chairs.length - 1))].at);
    const found = blocks.filter((other) => {
      if (other === block) return false;
      const shape = outlines.get(other.id);
      if (!shape || shape.some(([x, y]) => x * block.back[0] + y * block.back[1] > front.depth + block.gap)) return false;
      return looks.some(([x, y]) => {
        const far = Math.hypot(focus[0] - x, focus[1] - y) || 1;
        return crossings([x, y], [(focus[0] - x) / far, (focus[1] - y) / far], shape).some((n) => n < far);
      });
    });
    inFront.set(block.id, found);
  }
  return inFront;
}

// The tier each section is on. A number in the hundreds says so itself; for the rest it's their name, or what's in front of them.
function levelsOf(blocks, inFront, focus) {
  const hundreds = new Map(blocks.map((block) => [block.id, Number(HUNDREDS.exec(block.section.name || "")?.[1]) || 0]));
  const numbered = [...hundreds.values()].filter(Boolean);
  const arena = numbered.length >= Math.max(4, blocks.length * 0.4);
  const tiers = [...new Set(numbered)].sort((a, b) => a - b);

  const away = (block) => Math.min(...block.rows[0].chairs.map(({ at }) => Math.hypot(at[0] - focus[0], at[1] - focus[1])));
  const levels = new Map();
  for (const block of [...blocks].sort((a, b) => away(a) - away(b))) {
    const own = block.section.layout?.level;
    const before = Math.max(-1, ...inFront.get(block.id).map((other) => levels.get(other.id) ?? -1));
    const name = block.section.name || "";
    let level;
    if (Number.isInteger(own)) level = own;
    else if (arena && hundreds.get(block.id)) level = tiers.indexOf(hundreds.get(block.id)) + 1;
    else if (FLAT_NAME.test(name)) level = 0;
    else if (HIGH_NAME.test(name)) level = Math.max(2, before + 1);
    else level = arena ? Math.max(0, before) : Math.max(1, before);
    levels.set(block.id, level);
  }
  return { levels, arena };
}

// How high the first row of each section stands, and how much each row adds, in metres.
function heightsOf(blocks, inFront, { levels, arena }, scale) {
  const heights = new Map();
  const topOf = (id) => heights.get(id).base + heights.get(id).rise * (heights.get(id).rows - 1);
  for (const level of [...new Set(levels.values())].sort((a, b) => a - b)) {
    const below = Math.max(0, ...[...heights.keys()].map(topOf));
    const start = level === 0 ? 0 : level === 1 ? (arena ? FIRST_STEP : 0) : below + TIER_GAP;
    const slope = slopeOf(arena ? ARENA_SLOPES : HALL_SLOPES, level);
    const here = blocks.filter((block) => levels.get(block.id) === level).sort((a, b) => inFront.get(a.id).length - inFront.get(b.id).length);
    for (const block of here) {
      const rise = (block.gap * scale || ROW) * slope;
      // One that carries on behind another of its own tier starts where that one stops.
      const before = inFront.get(block.id).filter((other) => levels.get(other.id) === level && heights.has(other.id));
      const base = level && before.length ? Math.max(...before.map((other) => topOf(other.id))) + (rise || ROW * slope) : start;
      heights.set(block.id, { base, rise, rows: block.rows.length });
    }
  }
  return heights;
}

const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);

// The steps the chairs stand on, as triangles: a tread and a riser for each row, closed at the sides and the back, down to the floor.
function stepsOf(blocks, heights, place, scale) {
  const out = [];
  for (const block of blocks) {
    const { base, rise } = heights.get(block.id);
    if (!base && !rise) continue;
    const deep = Math.max(block.gap * scale, ROW * 0.9) / 2;
    const [bx, bz] = block.back;
    const [ax, az] = block.along;
    block.rows.forEach((row, r) => {
      const high = base + rise * r;
      const spots = row.chairs.map((chair) => place(chair.at));
      const every = Math.max(1, Math.round(1.5 / CHAIR));
      const line = spots.filter((_, i) => i % every === 0 || i === spots.length - 1);
      const [first, last] = [line[0], line.at(-1)];
      const edge = [[first[0] - ax * CHAIR * 0.7, first[1] - az * CHAIR * 0.7], ...line, [last[0] + ax * CHAIR * 0.7, last[1] + az * CHAIR * 0.7]];
      const front = (p, y) => [p[0] - bx * deep, y, p[1] - bz * deep];
      const rear = (p, y) => [p[0] + bx * deep, y, p[1] + bz * deep];
      const under = r ? high - rise : 0;
      for (let i = 1; i < edge.length; i += 1) {
        const [p, q] = [edge[i - 1], edge[i]];
        quad(out, front(p, high), front(q, high), rear(q, high), rear(p, high));
        quad(out, front(p, under), front(q, under), front(q, high), front(p, high));
        if (r === block.rows.length - 1) quad(out, rear(p, 0), rear(q, 0), rear(q, high), rear(p, high));
      }
      for (const end of [edge[0], edge.at(-1)]) quad(out, front(end, 0), rear(end, 0), rear(end, high), front(end, high));
    });
  }
  return new Float32Array(out);
}

// Whichever side of a stage its audience is on, as a quarter turn; null when they're all round it.
function audienceSide(at, turn, chairs) {
  const angle = (turn * Math.PI) / 180;
  let [sx, sz, far] = [0, 0, 0];
  for (const [x, z] of chairs) {
    const [dx, dz] = [x - at[0], z - at[1]];
    sx += dx * Math.cos(angle) + dz * Math.sin(angle);
    sz += -dx * Math.sin(angle) + dz * Math.cos(angle);
    far += Math.hypot(dx, dz);
  }
  if (Math.hypot(sx, sz) < far * 0.3) return null;
  return Math.abs(sz) >= Math.abs(sx) ? (sz >= 0 ? 0 : 180) : sx >= 0 ? 270 : 90;
}

// People standing in a zone without seats, a little over half a metre apart and never quite in line.
const MOST_STANDING = 3000;
function standingIn(points) {
  const box = boundsOf([points]);
  const step = Math.max(0.65, Math.sqrt((box.width * box.height) / MOST_STANDING));
  const out = [];
  for (let r = 0; r * step < box.height; r += 1) {
    for (let c = 0; c * step < box.width; c += 1) {
      const at = [box.left + (c + (r % 2 ? 0.75 : 0.25)) * step, box.top + (r + 0.5 + ((c * 37) % 7) / 40) * step];
      if (isInside(at, points)) out.push(at);
    }
  }
  return out;
}

const TOPS = { ring: 1.2, stage: 1.2, runway: 1, booth: 1.4 };

// The whole scene for one map, or null when there's nothing for the seats to face. `focus` is one of focusChoices().
export function buildSeatView({ sections = [], seats = [], field = null, decor = null, places = [], aspect = 1, focus = "field" }) {
  const choices = focusChoices({ field, places });
  const chosen = choices.find((choice) => choice.id === focus) ?? choices[0];
  if (!chosen || !seats.length) return null;

  const ar = aspectRatio(aspect);
  const outlines = sectionOutlines(sections, ar);
  const middleOf = (points) => [mean(points.map((p) => p[0])), mean(points.map((p) => p[1]))];
  const stage = hasField(field) ? stageOf(field, outlines, ar) : null;
  const fieldAt = stage ? middleOf(stage.points) : null;
  const placeAt = (place) => [place.x * ar, place.y];
  const target = places.find((place) => place.id === chosen.id);
  const origin = target ? placeAt(target) : fieldAt;

  const blocks = rowsOf(sections, seats, ar);
  if (!blocks.length) return null;
  const rowGap = median(blocks.map((block) => block.gap).filter(Boolean));
  const scale = Math.min(5, Math.max(CHAIR / measureSeatPitch(seats, ar), rowGap ? ROW / rowGap : 0));
  const place = ([x, y]) => [(x - origin[0]) * scale, (y - origin[1]) * scale];

  const inFront = sectionsInFront(blocks, outlines, origin);
  const tiers = levelsOf(blocks, inFront, origin);
  const heights = heightsOf(blocks, inFront, tiers, scale);

  const ids = [];
  const position = [];
  const turn = [];
  for (const block of blocks) {
    const { base, rise } = heights.get(block.id);
    const facing = Math.atan2(block.back[0], block.back[1]);
    block.rows.forEach((row, r) => {
      for (const chair of row.chairs) {
        const [x, z] = place(chair.at);
        ids.push(chair.id);
        position.push(x, base + rise * r, z);
        turn.push(facing);
      }
    });
  }
  const spots = ids.map((_, i) => [position[i * 3], position[i * 3 + 2]]);

  const things = [];
  if (stage) {
    const points = stage.points.map(place);
    const fit = stage.platform ? Math.hypot(points[0][0] - place(fieldAt)[0], points[0][1] - place(fieldAt)[1]) : 0;
    const own = Math.hypot((Number(field.width) * ar) / 2, Number(field.height) / 2) * scale;
    const shrunk = stage.platform && points.length === 4 && own ? fit / own : 1;
    const turned = Number(field.rotation) || 0;
    const at = place(fieldAt);
    things.push({
      id: "field",
      shape: field.shape,
      points: points.map(([x, z]) => [x - at[0], z - at[1]]),
      platform: stage.platform?.map(place).map(([x, z]) => [x - at[0], z - at[1]]) ?? null,
      at,
      width: Number(field.width) * ar * scale * shrunk,
      depth: Number(field.height) * scale * shrunk,
      rotation: turned,
      top: TOPS[field.shape] ?? 0,
      side: field.shape === "stage" ? audienceSide(at, turned, spots) : null,
    });
  }
  for (const item of places) {
    const kind = placeKind(item.kind);
    if (!kind?.size) continue;
    const at = place(placeAt(item));
    const shape = PLACE_SHAPES[item.kind] ?? "box";
    things.push({
      id: item.id,
      shape,
      at,
      width: item.width * ar * scale,
      depth: item.height * scale,
      rotation: item.rotation,
      top: kind.tall,
      raised: kind.raised ?? 0,
      side: shape === "stage" || shape === "booth" ? audienceSide(at, item.rotation, spots) : null,
    });
  }

  const facing = things.find((thing) => thing.id === chosen.id);
  const highest = Math.max(...[...heights.values()].map(({ base, rise, rows }) => base + rise * (rows - 1)));
  const hall = buildingOf(decor, ar).areas.filter((area) => area.tone === "hall").flatMap((area) => area.points);
  // Anything standing on the floor is inside the room, even off to the side of the seats.
  const corners = things.flatMap(({ at, width, depth }) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [at[0] + (x * Math.hypot(width, depth)) / 2, at[1] + (z * Math.hypot(width, depth)) / 2]));
  const room = wrap([...[...outlines.values()].flat(), ...hall].map(place).concat(corners));
  const centre = middleOf(room);
  return {
    label: chosen.label,
    // Where it is on the map, in canvas units.
    origin,
    // Where eyes rest: a performer's chest on a stage, or the middle of a screen.
    look: [facing.at[0], facing.raised ? facing.raised + facing.top / 2 : facing.top + (facing.shape === "booth" ? 0.3 : 1), facing.at[1]],
    chairs: { ids, position: new Float32Array(position), turn: new Float32Array(turn), indexById: new Map(ids.map((id, i) => [id, i])) },
    steps: stepsOf(blocks, heights, place, scale),
    standing: sections.filter((section) => section.kind === "ga" && outlines.has(section.id)).flatMap((section) => standingIn(outlines.get(section.id).map(place))),
    things,
    // A few metres of floor behind the last row, then the wall.
    walls: room.map(([x, z]) => {
      const far = Math.hypot(x - centre[0], z - centre[1]) || 1;
      return [x + ((x - centre[0]) / far) * 4, z + ((z - centre[1]) / far) * 4];
    }),
    highest,
    // A pitch is most likely under the sky; anything else has a roof.
    openAir: field?.shape === "pitch",
    levels: tiers.levels,
    scale,
  };
}

// Where someone in this seat sees from, or null when the seat isn't in the scene.
export function eyesAt(view, seatId) {
  const i = view?.chairs.indexById.get(seatId);
  if (i === undefined) return null;
  const [x, y, z] = view.chairs.position.subarray(i * 3, i * 3 + 3);
  return [x, y + EYES, z];
}
