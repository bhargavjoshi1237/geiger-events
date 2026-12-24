// Seat colours for the organiser's map, checked apart from each other, from the blue of a chosen seat, and on both the light and dark map.
export const SEAT_COLORS = [
  { hex: "#e13154", name: "Red" },
  { hex: "#30a890", name: "Teal" },
  { hex: "#8546e8", name: "Violet" },
  { hex: "#d48140", name: "Orange" },
  { hex: "#53760e", name: "Green" },
  { hex: "#b813a0", name: "Magenta" },
  { hex: "#a787cf", name: "Lavender" },
];

export const CHOSEN = "#3b82f6";
export const PARTLY_CHOSEN = "#93c5fd";

export const neutralsFor = (light) =>
  light
    ? { open: "#a1a1aa", faint: "#dcdce0", hold: "#3f3f46" }
    : { open: "#6e6e6e", faint: "#363636", hold: "#d4d4d8" };

export const colorName = (hex) => SEAT_COLORS.find((c) => c.hex === hex)?.name || "Custom";

// The first colour nothing in the list uses yet; they repeat once all are taken.
export function nextColor(items) {
  const used = new Set((items || []).map((item) => item.color));
  return (SEAT_COLORS.find((c) => !used.has(c.hex)) || SEAT_COLORS[(items || []).length % SEAT_COLORS.length]).hex;
}

export function fade(hex, alpha = 0.35) {
  const n = parseInt(String(hex).slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
