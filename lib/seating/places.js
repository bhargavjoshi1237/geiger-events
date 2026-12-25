import { aspectRatio } from "./geometry.js";

// Everything on a venue map that isn't a seat. Saved in the map's settings as { id, kind, x, y, label }, where x and y are its middle in percent.
// A kind with a `size` takes up floor, so it also has width, height and rotation; the rest are markers of one size on screen.
//   rank     who gives way when two markers would overlap: the lower number stays
//   tall     how high it stands in the view from a seat, in metres
//   raised   how far off the floor it hangs there
//   faced    seats can look at it, so it can be the focus of that view

export const PLACE_GROUPS = [
  { key: "doors", label: "Doors and ways through" },
  { key: "facilities", label: "Facilities" },
  { key: "food", label: "Food and shopping" },
  { key: "help", label: "Help and safety" },
  { key: "travel", label: "Getting here" },
  { key: "stage", label: "Stage and production" },
];

const group = (key, rank, kinds) => kinds.map(([kind, label, extra]) => ({ kind, label, group: key, rank, ...extra }));

export const PLACE_KINDS = [
  ...group("doors", 1, [
    ["gate", "Gate"],
    ["entrance", "Entrance"],
    ["exit", "Exit"],
    ["fire-exit", "Fire exit"],
    ["accessible-entrance", "Accessible entrance"],
    ["vip-entrance", "VIP entrance"],
    ["stairs", "Stairs", { rank: 4 }],
    ["escalator", "Escalator", { rank: 4 }],
    ["lift", "Lift", { rank: 3 }],
    ["ramp", "Ramp", { rank: 4 }],
  ]),
  ...group("facilities", 3, [
    ["washroom", "Washrooms", { rank: 2 }],
    ["accessible-washroom", "Accessible washroom", { rank: 2 }],
    ["family-room", "Family room"],
    ["cloakroom", "Cloakroom"],
    ["lockers", "Lockers"],
    ["water", "Drinking water"],
    ["atm", "Cash machine"],
    ["charging", "Phone charging", { rank: 5 }],
    ["quiet-room", "Quiet room"],
    ["prayer-room", "Prayer room"],
    ["smoking-area", "Smoking area", { rank: 5 }],
    ["wifi", "Wi-Fi", { rank: 5 }],
  ]),
  ...group("food", 4, [
    ["food", "Food"],
    ["bar", "Bar"],
    ["coffee", "Coffee"],
    ["snacks", "Snacks"],
    ["merch", "Merchandise"],
    ["lounge", "Lounge"],
  ]),
  ...group("help", 2, [
    ["first-aid", "First aid"],
    ["information", "Information"],
    ["box-office", "Box office"],
    ["security", "Security"],
    ["ticket-check", "Ticket check"],
    ["defibrillator", "Defibrillator"],
    ["fire-extinguisher", "Fire extinguisher", { rank: 5 }],
    ["meeting-point", "Meeting point"],
    ["lost-property", "Lost property", { rank: 4 }],
  ]),
  ...group("travel", 3, [
    ["parking", "Parking"],
    ["accessible-parking", "Accessible parking"],
    ["bike-parking", "Bike parking"],
    ["ev-charging", "Electric car charging", { rank: 5 }],
    ["taxi", "Taxis and pick-up"],
    ["bus", "Bus stop"],
    ["train", "Train or metro"],
  ]),
  ...group("stage", 0, [
    ["second-stage", "Stage", { size: [22, 10], tall: 1.2, faced: true }],
    ["catwalk", "Catwalk", { size: [6, 20], tall: 1, faced: true }],
    ["screen", "Big screen", { size: [14, 2], tall: 5, raised: 5, faced: true }],
    ["dj-booth", "DJ booth", { size: [8, 4], tall: 1.4, faced: true }],
    ["sound-desk", "Sound desk", { size: [7, 5], tall: 1.3 }],
    ["camera", "Camera platform", { size: [4, 4], tall: 1 }],
    ["speakers", "Speakers", { size: [3, 3], tall: 3 }],
    ["dance-floor", "Dance floor", { size: [18, 14], tall: 0.05 }],
    ["barrier", "Barrier", { size: [24, 1], tall: 1.1 }],
  ]),
];

const BY_KIND = new Map(PLACE_KINDS.map((item) => [item.kind, item]));
export const placeKind = (kind) => BY_KIND.get(kind) ?? null;

// What it's called: its own name, or what it is.
export const placeName = (place) => place.label || placeKind(place.kind)?.label || "";

export const MAX_PLACES = 200;
const LONGEST_NAME = 40;

const within = (value, low, high, otherwise) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : otherwise;
};
const spot = (value) => Math.round(within(value, 0, 100, 50) * 100) / 100;

export function normalizePlace(place) {
  const known = placeKind(place?.kind);
  if (!known || !place.id) return null;
  const out = { id: String(place.id), kind: known.kind, x: spot(place.x), y: spot(place.y), label: String(place.label ?? "").slice(0, LONGEST_NAME) };
  if (!known.size) return out;
  return {
    ...out,
    width: within(place.width, 0.5, 100, known.size[0]),
    height: within(place.height, 0.5, 100, known.size[1]),
    rotation: ((within(place.rotation, -3600, 3600, 0) % 360) + 360) % 360,
  };
}

export const normalizePlaces = (list) => (Array.isArray(list) ? list.map(normalizePlace).filter(Boolean).slice(0, MAX_PLACES) : []);

// The kinds that match what was typed, in their groups; every kind when nothing was.
export function findKinds(text = "") {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return PLACE_GROUPS.map((g) => ({
    ...g,
    kinds: PLACE_KINDS.filter((k) => k.group === g.key && words.every((word) => `${k.label} ${g.label} ${k.kind}`.toLowerCase().includes(word))),
  })).filter((g) => g.kinds.length);
}

const TEXT = 6.3;
const GAP = 3;
const overlaps = (a, b) => a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;

// Where everything goes on a map `size` pixels big showing `view`: { place, x, y, named } for a marker, with width and height too for what
// takes up floor. A marker that would sit on a more important one is left out until there's room, and so is a name.
export function layoutPlaces(places, view, size, aspect, { icon = 24 } = {}) {
  if (!view?.spanX || !size?.width) return [];
  const ar = aspectRatio(aspect);
  const [sx, sy] = [size.width / view.spanX, size.height / view.spanY];
  const areas = [];
  const markers = [];
  for (const place of places) {
    const x = (place.x * ar - view.xMin) * sx;
    const y = (place.y - view.yMin) * sy;
    if (placeKind(place.kind)?.size) {
      const [width, height] = [place.width * ar * sx, place.height * sy];
      const reach = Math.hypot(width, height) / 2;
      if (x > -reach && x < size.width + reach && y > -reach && y < size.height + reach) areas.push({ place, x, y, width, height });
    } else if (x > -icon && x < size.width + icon && y > -icon && y < size.height + icon) {
      markers.push({ place, x, y });
    }
  }

  const kept = [];
  const taken = [];
  const inOrder = markers.map((marker, i) => ({ marker, i, rank: placeKind(marker.place.kind).rank })).sort((a, b) => a.rank - b.rank || a.i - b.i);
  for (const { marker } of inOrder) {
    const { x, y } = marker;
    const box = { left: x - icon / 2, right: x + icon / 2, top: y - icon / 2, bottom: y + icon / 2 };
    if (taken.some((other) => overlaps(box, other))) continue;
    taken.push(box);
    kept.push({ ...marker, box });
  }
  // Names come after every marker has its place. An icon says what it is, so only a name of its own is written out.
  for (const item of kept) {
    if (!item.place.label) continue;
    const half = (item.place.label.length * TEXT) / 2;
    const under = { left: item.x - half, right: item.x + half, top: item.box.bottom + 1, bottom: item.box.bottom + 15 };
    if (taken.some((other) => other !== item.box && overlaps(under, other))) continue;
    taken.push(under);
    item.named = true;
  }
  return [...areas, ...kept.map(({ box, ...item }) => ({ ...item, named: Boolean(item.named), half: (box.right - box.left) / 2 }))];
}
