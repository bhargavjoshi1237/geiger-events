
export const GUEST_LAYOUTS = [
  { key: "grid", label: "Grid" },
  { key: "list", label: "List" },
];

export const GUEST_COLUMN_OPTIONS = [
  { key: 2, label: "2" },
  { key: 3, label: "3" },
  { key: 4, label: "4" },
];

export const GUEST_IMAGE_SHAPES = [
  { key: "square", label: "Square" },
  { key: "portrait", label: "Portrait" },
  { key: "circle", label: "Circle" },
];

export const GUEST_IMAGE_FITS = [
  { key: "cover", label: "Fill frame" },
  { key: "contain", label: "Fit inside" },
];

export const GUEST_CARD_STYLES = [
  { key: "plain", label: "Plain" },
  { key: "card", label: "Card" },
];

export const GUEST_ALIGNS = [
  { key: "left", label: "Left" },
  { key: "center", label: "Center" },
];

// Where a cropped photo is anchored vertically, as an object-position percentage.
export const GUEST_FOCUS_OPTIONS = [
  { key: 0, label: "Top" },
  { key: 20, label: "Face" },
  { key: 50, label: "Centre" },
];

export const GUEST_ZOOM_OPTIONS = [
  { key: 1, label: "1×" },
  { key: 1.4, label: "1.4×" },
  { key: 1.8, label: "1.8×" },
  { key: 2.2, label: "2.2×" },
];

export const GUEST_ROW_OPTIONS = [
  { key: 0, label: "All" },
  { key: 1, label: "1 row" },
  { key: 2, label: "2 rows" },
  { key: 3, label: "3 rows" },
];

export const DEFAULT_GUEST_DISPLAY = {
  layout: "grid",
  columns: 3,
  imageShape: "square",
  imageFit: "cover",
  cardStyle: "plain",
  align: "left",
  showBio: true,
  focusY: 50,
  zoom: 1,
  visibleRows: 0,
};

function oneOf(list, value, fallback) {
  return list.some((o) => o.key === value) ? value : fallback;
}

function clamp(n, min, max, fallback) {
  if (n === null || n === undefined || n === "") return fallback;
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
}

export function resolveGuestDisplay(value) {
  const v = value && typeof value === "object" ? value : {};
  const columns = Number(v.columns);
  return {
    layout: oneOf(GUEST_LAYOUTS, v.layout, DEFAULT_GUEST_DISPLAY.layout),
    columns: oneOf(GUEST_COLUMN_OPTIONS, columns, DEFAULT_GUEST_DISPLAY.columns),
    imageShape: oneOf(GUEST_IMAGE_SHAPES, v.imageShape, DEFAULT_GUEST_DISPLAY.imageShape),
    imageFit: oneOf(GUEST_IMAGE_FITS, v.imageFit, DEFAULT_GUEST_DISPLAY.imageFit),
    cardStyle: oneOf(GUEST_CARD_STYLES, v.cardStyle, DEFAULT_GUEST_DISPLAY.cardStyle),
    align: oneOf(GUEST_ALIGNS, v.align, DEFAULT_GUEST_DISPLAY.align),
    showBio: v.showBio !== false,
    focusY: clamp(v.focusY, 0, 100, DEFAULT_GUEST_DISPLAY.focusY),
    zoom: clamp(v.zoom, 1, 3, DEFAULT_GUEST_DISPLAY.zoom),
    visibleRows: oneOf(GUEST_ROW_OPTIONS, Number(v.visibleRows), DEFAULT_GUEST_DISPLAY.visibleRows),
  };
}

export const GUEST_BIO_FORMATS = [
  { key: "text", label: "Text" },
  { key: "html", label: "HTML" },
];

// HTML bios live in `bioHtml` beside the plain `bio`, so switching format never loses either.
export function isHtmlBio(guest) {
  return guest?.bioFormat === "html" && !!String(guest?.bioHtml || "").trim();
}

// A guest's own crop wins over the section default; both are optional on the guest.
export function guestCrop(guest, display) {
  return {
    focusY: clamp(guest?.focusY, 0, 100, display.focusY),
    zoom: clamp(guest?.zoom, 1, 3, display.zoom),
  };
}

// Inline style that anchors and zooms a cover-cropped photo.
export function guestCropStyle({ focusY, zoom }) {
  const origin = `50% ${focusY}%`;
  return {
    objectPosition: origin,
    transformOrigin: origin,
    transform: zoom > 1 ? `scale(${zoom})` : undefined,
  };
}

export const GUEST_GRID_COLUMNS = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-2 lg:grid-cols-3",
  4: "sm:grid-cols-2 lg:grid-cols-4",
};

export const GUEST_SHAPE_CLASS = {
  square: "aspect-square rounded-lg",
  portrait: "aspect-[4/5] rounded-lg",
  circle: "aspect-square rounded-full",
};

export const GUEST_FIT_CLASS = {
  cover: "object-cover",
  contain: "object-contain",
};
