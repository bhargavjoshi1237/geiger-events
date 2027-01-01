// Display settings for built-in event page sections, each resolved against safe defaults.

function oneOf(list, value, fallback) {
  return list.some((o) => o.key === value) ? value : fallback;
}

function objectOf(value) {
  return value && typeof value === "object" ? value : {};
}

// The editor offers a few round numbers; any whole number up to this works.
export const MOST_VISIBLE = 50;
export const visibleOf = (value) => (Number.isInteger(Number(value)) && value >= 0 && value <= MOST_VISIBLE ? Number(value) : 0);

export const HIGHLIGHT_STYLES = [
  { key: "ledger", label: "Ledger", hint: "Numbered rows, title beside its detail" },
  { key: "grid", label: "Numbered grid", hint: "Columns of big numbers" },
];

export const HIGHLIGHT_VISIBLE_OPTIONS = [
  { key: 0, label: "All" },
  { key: 2, label: "2" },
  { key: 3, label: "3" },
  { key: 4, label: "4" },
  { key: 6, label: "6" },
];

export const DEFAULT_HIGHLIGHTS_DISPLAY = { style: "ledger", visible: 0 };

export function resolveHighlightsDisplay(value) {
  const v = objectOf(value);
  return {
    style: oneOf(HIGHLIGHT_STYLES, v.style, DEFAULT_HIGHLIGHTS_DISPLAY.style),
    visible: visibleOf(v.visible),
  };
}

export const FAQ_VISIBLE_OPTIONS = [
  { key: 0, label: "All" },
  { key: 3, label: "3" },
  { key: 5, label: "5" },
  { key: 8, label: "8" },
];

export const DEFAULT_FAQ_DISPLAY = { visible: 0 };

export function resolveFaqDisplay(value) {
  const v = objectOf(value);
  return { visible: visibleOf(v.visible) };
}

export const LOCATION_LAYOUTS = [
  { key: "stacked", label: "Stacked", hint: "Map on top, places below" },
  { key: "list-left", label: "List left", hint: "Places beside the map, on the left" },
  { key: "list-right", label: "List right", hint: "Places beside the map, on the right" },
];

export const MAP_WIDTHS = [
  { key: 50, label: "50%" },
  { key: 60, label: "60%" },
  { key: 70, label: "70%" },
  { key: 80, label: "80%" },
];

export const DEFAULT_LOCATION_DISPLAY = { layout: "stacked", mapWidth: 60 };

export function resolveLocationDisplay(value) {
  const v = objectOf(value);
  return {
    layout: oneOf(LOCATION_LAYOUTS, v.layout, DEFAULT_LOCATION_DISPLAY.layout),
    mapWidth: oneOf(MAP_WIDTHS, Number(v.mapWidth), DEFAULT_LOCATION_DISPLAY.mapWidth),
  };
}
