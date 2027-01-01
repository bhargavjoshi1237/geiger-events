import { c } from "../control/catalog/builders.js";
import { DEFAULT_GALLERY, GALLERY_LAYOUTS, GALLERY_SLIDES_OPTIONS } from "../events/gallery.js";
import { DEFAULT_GUEST_DISPLAY, GUEST_ALIGNS, GUEST_CARD_STYLES, GUEST_COLUMN_OPTIONS, GUEST_IMAGE_FITS, GUEST_IMAGE_SHAPES, GUEST_LAYOUTS, GUEST_ROW_OPTIONS } from "../events/guests.js";
import { applySection, sectionSettings } from "../events/schedule_items.js";
import { DEFAULT_FAQ_DISPLAY, DEFAULT_HIGHLIGHTS_DISPLAY, DEFAULT_LOCATION_DISPLAY, HIGHLIGHT_STYLES, LOCATION_LAYOUTS, MAP_WIDTHS, MOST_VISIBLE } from "../events/section_display.js";
import { diffList } from "./edits.js";

// How single sections of the event page are shown. The same settings as on each section's own screen; the phone app has no place for them, so they live here.

const pick = (key, label, list, extra) => c(key, label, "select", { options: list.map((item) => ({ value: item.key, label: item.label })), ...extra });
const count = (key, label) => c(key, label, "number", { min: 0, max: MOST_VISIBLE, hint: "0 shows all." });
const look = (id, title, description, defaults, fields) => ({ id, key: id.slice("event.".length), title, description, defaults, panels: [{ fields }] });

export const DISPLAY_GROUPS = [
  look("event.guestsDisplay", "Guests layout", "How the people on the page are shown. Phones have their own guest settings in update_phone.", DEFAULT_GUEST_DISPLAY, [
    pick("layout", "Layout", GUEST_LAYOUTS),
    pick("columns", "In a row", GUEST_COLUMN_OPTIONS, { hint: "Fewer in a row makes the photos bigger." }),
    pick("imageShape", "Photo shape", GUEST_IMAGE_SHAPES),
    pick("imageFit", "Photo fit", GUEST_IMAGE_FITS),
    c("focusY", "Photo focus", "number", { min: 0, max: 100, hint: "Which part of a cut photo shows: 0 is the top, 20 suits faces, 50 is the middle. One person's own photo is set in event.guests." }),
    c("zoom", "Photo zoom", "number", { min: 1, max: 3 }),
    pick("cardStyle", "Card", GUEST_CARD_STYLES),
    pick("align", "Text", GUEST_ALIGNS),
    c("showBio", "Show bios", "switch"),
    pick("visibleRows", "Rows before Show more", GUEST_ROW_OPTIONS),
  ]),
  look("event.galleryDisplay", "Gallery layout", "How the photos on the page are shown.", DEFAULT_GALLERY, [
    pick("layout", "Layout", GALLERY_LAYOUTS),
    pick("slidesPerView", "Photos side by side", GALLERY_SLIDES_OPTIONS, { hint: "Only for the carousel." }),
    c("autoplay", "Moves by itself", "switch"),
    c("autoplaySeconds", "Seconds per photo", "number", { min: 1, max: 60 }),
    c("loop", "Starts again at the end", "switch"),
    c("arrows", "Arrows", "switch"),
    c("dots", "Dots", "switch"),
  ]),
  look("event.highlightsDisplay", "What to expect layout", "How the highlights are shown.", DEFAULT_HIGHLIGHTS_DISPLAY, [pick("style", "Style", HIGHLIGHT_STYLES), count("visible", "How many before Show more")]),
  look("event.faqDisplay", "FAQ layout", "How many questions show on computers. Phones have their own number in update_phone.", DEFAULT_FAQ_DISPLAY, [count("visible", "How many before Show more")]),
  look("event.locationDisplay", "Location layout", "Where the map sits on computers.", DEFAULT_LOCATION_DISPLAY, [pick("layout", "Layout", LOCATION_LAYOUTS), pick("mapWidth", "Map's share of the row", MAP_WIDTHS, { hint: "Only when the list is beside the map." })]),
  {
    ...look("event.scheduleDisplay", "Schedule layout", "How the sessions are shown.", sectionSettings([]), [
      pick("layout", "Layout", [{ key: "list", label: "List" }, { key: "flex", label: "Two columns" }, { key: "timeline", label: "Timeline" }]),
      pick("spacing", "Space between sessions", [{ key: "tight", label: "Tight" }, { key: "normal", label: "Normal" }, { key: "wide", label: "Wide" }]),
      pick("frame", "Panel around it", [{ key: "boxed", label: "Yes" }, { key: "bare", label: "No" }]),
      count("collapseAfter", "How many before Show all"),
    ]),
    // Every session carries the schedule's look, so there is none to keep while the schedule is empty.
    read: (row) => (row.metadata?.schedule?.length ? sectionSettings(row.metadata.schedule) : undefined),
    edits(row, next) {
      const stored = row.metadata?.schedule;
      return Array.isArray(stored) && stored.length ? diffList(["metadata", "schedule"], stored, applySection(stored, next)) : null;
    },
    empty: "The schedule is empty. Add its sessions first, then set how they look.",
  },
];
