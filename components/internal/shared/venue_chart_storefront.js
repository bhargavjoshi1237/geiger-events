import { boundsOf, fitsUpright, roomAround, roundCorners } from "@/lib/seating/outline";
import { isTraced, nameSpot } from "@/lib/seating/traced";

// How the buyer's map is drawn. Colour means you can still buy it; the shape of a chair says what kind it is; everything else is
// the page's own background and text colours mixed, so the map follows the event's theme.

export const DEFAULT_INK = { bg: [22, 22, 22], fg: [231, 231, 231], font: "sans-serif" };

let probe = null;

// Any colour the browser understands, as red, green and blue.
function toRgb(color) {
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  return [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

export function readInk(element) {
  const style = getComputedStyle(element);
  return { bg: toRgb(style.backgroundColor), fg: toRgb(style.color), font: style.fontFamily || DEFAULT_INK.font };
}

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16) || 0);
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const css = (rgb, alpha = 1) => `rgba(${rgb.map(Math.round).join(",")},${alpha})`;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

const BLACK = [0, 0, 0];
const DARK = [22, 22, 22];
const WHITE = [255, 255, 255];
const linear = (c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const brightness = (rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
const textOn = (rgb) => (brightness(rgb) > 0.18 ? DARK : WHITE);

// On a light page the blocks are white sheets on a grey floor; on a dark one they're the lighter layer on a dark floor.
function tonesOf({ bg, fg }) {
  const light = brightness(bg) > 0.4;
  const tone = (onLight, onDark) => mix(bg, fg, light ? onLight : onDark);
  return {
    ground: tone(0.08, 0),
    hall: tone(0.035, 0.05),
    block: tone(0.125, 0.12),
    sheet: tone(0, 0.09),
    edge: tone(0.15, 0.22),
    shut: tone(0.44, 0.24),
    shutText: tone(0, 0.8),
    taken: tone(0.26, 0.32),
    off: tone(0.12, 0.18),
    words: tone(0.55, 0.6),
    strong: tone(0.9, 0.9),
    stage: light ? mix(bg, fg, 0.92) : BLACK,
    stageText: light ? bg : fg,
  };
}

export const groundColor = (ink) => css(tonesOf(ink).ground);

// The same page colours for the view from a seat: a plain model of the room, where only the people on show have a colour of their own.
export function viewTones({ bg, fg }) {
  const light = brightness(bg) > 0.4;
  const tone = (onLight, onDark) => `rgb(${mix(bg, fg, light ? onLight : onDark).map(Math.round).join(",")})`;
  return {
    air: tone(0.08, 0.02),
    wall: tone(0.12, 0.05),
    floor: tone(0.2, 0.09),
    steps: tone(0.26, 0.16),
    chairs: [tone(0.44, 0.24), tone(0.48, 0.28)],
    people: [tone(0.55, 0.32), tone(0.78, 0.62)],
    top: tone(0, 0.92),
    side: tone(0.84, 0.3),
    figure: "#2e6bf3",
  };
}

// Good enough to tell whether a label fits; the browser does the real layout.
const widthOf = (text, size) => String(text).length * size * 0.58;

function label(ink, { text, x, y, size, weight = 500, color, alpha = 1, turn = 0 }) {
  return {
    type: "text",
    silent: true,
    x,
    y,
    rotation: (-turn * Math.PI) / 180,
    style: {
      legacy: false,
      text,
      x: 0,
      y: 0,
      align: "center",
      verticalAlign: "middle",
      font: `${weight} ${size}px ${ink.font}`,
      fill: css(color, alpha),
    },
  };
}

const circle = ([cx, cy], r, style) => ({ type: "circle", silent: true, shape: { cx, cy, r }, style });
const polygon = (points, style) => ({ type: "polygon", silent: true, shape: { points }, style });
const series = (z, data, renderItem) => ({ type: "custom", silent: true, z, data, renderItem });

// The building round the seats: its floor, its suites and lounges, and the walkways in the stands, which show once you're close.
function areaSeries({ z, areas, tones, alpha = 1 }) {
  if (!areas.length || alpha <= 0) return null;
  return series(z, areas.map(({ points }) => points[0]), (params, api) => {
    const area = areas[params.dataIndex];
    return area ? polygon(area.points.map((p) => api.coord(p)), { fill: css(tones[area.tone === "hall" ? "hall" : "block"]), opacity: alpha }) : null;
  });
}

function wordSeries({ words, ink, tones, scale }) {
  const shown = words.filter((word) => word.size * scale >= 7.5);
  if (!shown.length) return null;
  return series(1, shown.map(({ at }) => at), (params, api) => {
    const word = shown[params.dataIndex];
    if (!word) return null;
    const [x, y] = api.coord(word.at);
    const size = Math.round(Math.min(word.size * scale, 22));
    return label(ink, { text: word.text, x, y, size, weight: 600, color: word.strong ? tones.strong : tones.words, turn: word.rotation });
  });
}

// What everyone faces, with its name on it. A stage or cage is the darkest thing on the map, and a cage stands on a platform; a pitch or floor stays quiet.
function fieldSeries({ field, stage: { points, platform }, ink, tones, scale }) {
  const { left, top, width, height } = boundsOf([points]);
  const centre = [left + width / 2, top + height / 2];
  const dark = field.shape === "stage" || field.shape === "ring";
  return series(1, [centre], (params, api) => {
    const [x, y] = api.coord(centre);
    const size = Math.round(clamp(scale * 1.7, 9, 18));
    const named = field.label && fitsUpright({ width: width * scale, height: height * scale }, widthOf(field.label, size) + 6, size);
    const corners = points.map((p) => api.coord(p));
    return {
      type: "group",
      children: [
        ...(platform ? [polygon(platform.map((p) => api.coord(p)), { fill: css(tones.block) })] : []),
        polygon(points.length > 8 ? corners : roundCorners(corners, 3), { fill: css(dark ? tones.stage : tones.block), stroke: css(tones.edge), lineWidth: 1 }),
        ...(named ? [label(ink, { text: field.label, x, y, size, weight: 600, color: dark ? tones.stageText : tones.words })] : []),
      ],
    };
  });
}

// How thick a section's edge is drawn, in pixels, once the buyer is `near` enough for chairs.
const edgeWidth = (scale, near) => 1 + near * clamp(scale * 0.06, 0, 4);

// A turn that keeps text the right way up, for names that only fit along their block.
const readable = (deg) => ((((Number(deg) || 0) + 90) % 180) + 180) % 180 - 90;

// The room a name has: across the section as it lies on screen, and along its rows.
function roomFor(section, outline, spot, ar) {
  if (isTraced(section)) return { upright: roomAround(spot, outline), along: roomAround(spot, outline, section.rotation), rotation: 0 };
  const box = { width: (Number(section.width) || 0) * ar, height: Number(section.height) || 0 };
  return { upright: box, along: box, rotation: section.rotation };
}

function sectionSeries({ sections, outlines, ar, ink, tones, fade, scale, hoverId, colorBySectionId }) {
  const spots = sections.map((section) => nameSpot(section, ar));
  return series(2, spots, (params, api) => {
    const section = sections[params.dataIndex];
    const outline = outlines.get(section?.id);
    if (!outline) return null;
    const hex = colorBySectionId?.[section.id]?.hex;
    const rest = hex ? hexRgb(hex) : tones.shut;
    const block = hoverId === section.id ? mix(rest, ink.fg, hex ? 0.22 : 0.12) : rest;
    // A standing zone has no chairs to take over its colour and name as the buyer zooms in, so it keeps them.
    const near = section.kind === "ga" ? 0 : fade;
    const corner = isTraced(section) ? clamp(scale * 0.05, 0, 2) : clamp(scale * 0.4, 2, 8);
    const children = [
      polygon(roundCorners(outline.map((p) => api.coord(p)), corner), {
        fill: css(mix(block, tones.sheet, near)),
        stroke: css(mix(tones.hall, tones.edge, near)),
        lineWidth: edgeWidth(scale, near),
      }),
    ];

    // Names fade out as the chairs come in.
    const alpha = clamp(1 - near * 1.8, 0, 1);
    if (alpha > 0.02 && section.name) {
      const [x, y] = api.coord(spots[params.dataIndex]);
      const room = roomFor(section, outline, spots[params.dataIndex], ar);
      const box = { width: room.upright.width * scale, height: room.upright.height * scale, rotation: room.rotation };
      const most = Math.round(clamp(scale * 2.3, 9, 20));
      const sizes = Array.from({ length: most - 7 }, (_, i) => most - i);
      const upright = sizes.find((size) => fitsUpright(box, widthOf(section.name, size) + 3, size));
      const along = upright ? null : sizes.find((size) => widthOf(section.name, size) + 6 <= room.along.width * scale && size <= room.along.height * scale);
      if (upright || along) {
        children.push(
          label(ink, { text: section.name, x, y, size: upright || along, weight: 600, color: hex ? textOn(block) : tones.shutText, alpha, turn: upright ? 0 : readable(section.rotation) }),
        );
      }
    }
    return { type: "group", children };
  });
}

const OPEN = new Set(["available", "accessible", "restricted"]);

// How many chairs go in one shape; past a few hundred the browser is quicker with several.
const BATCH = 400;

// Chairs that look the same, drawn together as "chairs" shapes: { at: [[x, y]], r, square } in pixels.
export function chairShapes({ at, r, square = false, style }) {
  const out = [];
  for (let i = 0; i < at.length; i += BATCH) out.push({ type: "chairs", silent: true, shape: { at: at.slice(i, i + BATCH), r, square }, style });
  return out;
}

// The chairs that aren't chosen, all one size so the rows stay easy to follow: coloured if you can buy it, grey if not.
function chairSeries({ seats, ar, ink, tones, fade, pitch, hoverId, seatState, seatColorOf }) {
  const size = pitch * 0.38;
  const numbered = size >= 11;
  const r = Math.max(1.6, size);
  const looks = new Map();
  const numbers = [];

  for (const seat of seats) {
    const state = seatState?.(seat) || "available";
    if (state === "selected") continue;
    const at = [(Number(seat.x) || 0) * ar, Number(seat.y) || 0];
    const hovered = hoverId === seat.id;
    const open = OPEN.has(state);
    const own = open ? seatColorOf?.(seat, state) || "#6e6e6e" : state === "sold" ? "taken" : "off";
    const key = `${open ? state : ""}|${own}|${hovered}`;
    let look = looks.get(key);
    if (!look) {
      const rest = open ? hexRgb(own) : tones[own];
      const paint = hovered ? mix(rest, ink.fg, open ? 0.35 : 0.2) : rest;
      const reach = open && hovered ? r * 1.12 : r;
      const line = Math.max(1.2, reach * 0.26);
      const ring = state === "restricted";
      look = {
        at: [],
        paint,
        ring,
        square: state === "accessible",
        r: ring ? reach - line / 2 : state === "accessible" ? reach * 0.92 : reach,
        style: ring ? { fill: css(tones.sheet), stroke: css(paint), lineWidth: line, opacity: fade } : { fill: css(paint), opacity: fade },
      };
      looks.set(key, look);
    }
    look.at.push(at);
    if (open && numbered) numbers.push({ at, look, text: String(seat.seatLabel ?? "") });
  }

  return series(4, [[0, 0]], (params, api) => ({
    type: "group",
    children: [
      ...[...looks.values()].flatMap((look) => chairShapes({ ...look, at: look.at.map((p) => api.coord(p)) })),
      ...numbers.map(({ at, look, text }) => {
        const [x, y] = api.coord(at);
        return label(ink, {
          text,
          x,
          y: y + 0.5,
          size: clamp(Math.round(r * (text.length > 2 ? 0.72 : 0.9)), 9, 15),
          weight: 600,
          color: look.ring ? ink.fg : textOn(look.paint),
          alpha: fade,
        });
      }),
    ],
  }));
}

// The buyer's own seats, drawn at every zoom so they're never lost on the whole venue.
function chosenSeries({ chosen, ar, ink, pitch, seatColorOf }) {
  const data = chosen.map((seat) => [(Number(seat.x) || 0) * ar, Number(seat.y) || 0]);
  return series(6, data, (params, api) => {
    const seat = chosen[params.dataIndex];
    if (!seat) return null;
    const at = api.coord(data[params.dataIndex]);
    const r = Math.max(3.5, pitch * 0.4);
    const text = String(seat.seatLabel ?? "");
    return {
      type: "group",
      children: [
        circle(at, r + clamp(r * 0.32, 2, 5), { fill: css(ink.bg), stroke: seatColorOf?.(seat, "selected") || css(ink.fg), lineWidth: clamp(r * 0.16, 1.5, 2.5) }),
        circle(at, r, { fill: css(ink.fg) }),
        ...(r >= 9
          ? [label(ink, { text, x: at[0], y: at[1] + 0.5, size: clamp(Math.round(r * (text.length > 2 ? 0.75 : 0.95)), 9, 15), weight: 700, color: ink.bg })]
          : []),
      ],
    };
  });
}

const LETTER_GAP = 6;

// Where a row's letter goes, in pixels out from its last chair: inside the section when there's room between the chair and the edge,
// otherwise out on the open floor. In an aisle too narrow for both sections' letters there isn't one; the row's other end has it.
function letterAt({ edge, clear, way }, text, { size, pitch, scale, border }) {
  const half = (Math.abs(way[0]) * widthOf(text, size) + Math.abs(way[1]) * size) / 2;
  const inside = Math.max(pitch, pitch * 0.38 + LETTER_GAP + half);
  if (inside + half + LETTER_GAP + border / 2 <= edge * scale) return inside;
  const past = border / 2 + LETTER_GAP + half;
  return clear * scale >= (past + half) * 2 + LETTER_GAP ? edge * scale + past : null;
}

function rowSeries({ rows, ink, tones, fade, pitch, scale, view }) {
  const alpha = clamp((fade - 0.6) / 0.4, 0, 1);
  if (alpha <= 0 || pitch < 13) return null;
  const size = clamp(Math.round(pitch * 0.42), 9, 13);
  const room = { size, pitch, scale, border: edgeWidth(scale, fade) };
  const near = rows
    .filter((row) => row.x >= view.xMin && row.x <= view.xMax && row.y >= view.yMin && row.y <= view.yMax)
    .map((row) => ({ ...row, out: letterAt(row, row.label, room) }))
    .filter((row) => row.out !== null);
  if (!near.length) return null;
  return series(3, near.map((row) => [row.x, row.y]), (params, api) => {
    const row = near[params.dataIndex];
    if (!row) return null;
    const [x, y] = api.coord([row.x, row.y]);
    return label(ink, { text: row.label, x: x + row.way[0] * row.out, y: y + row.way[1] * row.out, size, color: tones.words, alpha });
  });
}

// `fade` runs from 0, the whole venue, to 1, close enough for every chair. `scale` is pixels to a canvas unit.
export function storefrontSeries({ field, stage, seatPitch, scale, building, ...rest }) {
  const shared = { ...rest, scale, tones: tonesOf(rest.ink), pitch: seatPitch * scale };
  const inStands = (area) => area.tone === "walkway";
  return [
    areaSeries({ ...shared, z: 0, areas: building.areas.filter((area) => !inStands(area)) }),
    wordSeries({ ...shared, words: building.words }),
    stage ? fieldSeries({ ...shared, field, stage }) : null,
    sectionSeries(shared),
    areaSeries({ ...shared, z: 3, areas: building.areas.filter(inStands), alpha: shared.fade }),
    rowSeries(shared),
    shared.seats.length ? chairSeries(shared) : null,
    shared.chosen.length ? chosenSeries(shared) : null,
  ].filter(Boolean);
}
