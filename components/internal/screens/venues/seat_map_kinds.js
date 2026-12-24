// The types a chair can have. `hex` repeats the colour for the canvas, which can't read a class name.
export const SEAT_KINDS = [
  { value: "standard", label: "Standard", hex: "#6b7280", dot: "bg-surface-strong border-border-strong" },
  { value: "wheelchair", label: "Wheelchair", hex: "#38bdf8", dot: "bg-sky-400/30 border-sky-400/50" },
  { value: "companion", label: "Companion", hex: "#7dd3fc", dot: "bg-sky-400/15 border-sky-400/30" },
  { value: "obstructed", label: "Obstructed view", hex: "#fbbf24", dot: "bg-amber-400/20 border-amber-400/40" },
  { value: "house", label: "House", hex: "#a78bfa", dot: "bg-violet-400/20 border-violet-400/40" },
];

// A chair taken off the map leaves its place faintly drawn, for the organiser only.
export const REMOVED = { value: "removed", label: "Removed", dot: "border-dashed border-border-strong" };

export const SEAT_KIND_HEX = { ...Object.fromEntries(SEAT_KINDS.map((kind) => [kind.value, kind.hex])), [REMOVED.value]: "rgba(128, 128, 128, 0.22)" };

export const seatKindLabel = (value) => SEAT_KINDS.find((kind) => kind.value === value)?.label ?? "Standard";
