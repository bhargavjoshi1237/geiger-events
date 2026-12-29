// The editor sections the builder can open, and the part of the event page each one changes. Labels match the editor's own list.

export const SCREENS = [
  { key: "basics", label: "Event details", part: "top" },
  { key: "location", label: "Location & Time", part: "location" },
  { key: "tickets", label: "Tickets", part: "register" },
  { key: "design", label: "Page design", part: "top", full: true },
  { key: "cover", label: "Cover Media", part: "top" },
  { key: "description", label: "Rich Description", part: "about" },
  { key: "highlights", label: "What to Expect", part: "expect" },
  { key: "schedule", label: "Schedule", part: "schedule" },
  { key: "guests", label: "Guests", part: "guests" },
  { key: "speakers", label: "Speakers", part: "guests" },
  { key: "faq", label: "FAQ", part: "faq" },
  { key: "sponsors", label: "Sponsor Spots", part: "sponsors" },
  { key: "infographics", label: "Infographics", part: "infographics" },
  { key: "video", label: "On-demand Video" },
  { key: "notes", label: "Section Notes" },
  { key: "disclaimer", label: "Disclaimer" },
  { key: "map", label: "Map & Directions", part: "location" },
  { key: "guidelines", label: "Dietary & Accessibility", part: "guidelines" },
  { key: "questions", label: "Custom Questions", part: "atregistration" },
  { key: "regsettings", label: "Registration Settings", part: "register" },
  { key: "rsvp", label: "RSVP Options", part: "register" },
  { key: "payments", label: "Payments", part: "register" },
  { key: "ticketrules", label: "Ticket Rules", part: "register" },
  { key: "offerings", label: "Offerings", part: "register" },
  { key: "slots", label: "Slots", part: "register" },
  { key: "releases", label: "Batched Releases", part: "register" },
  { key: "ctas", label: "Call to action", part: "register" },
  { key: "ticketselection", label: "Ticket Selection", part: "register" },
  { key: "express", label: "Express Lane", part: "register" },
  { key: "purchasedisclaimer", label: "Purchase Disclaimer" },
  { key: "purchasables", label: "Purchasables" },
  { key: "seating", label: "Seating", full: true },
  { key: "communication", label: "Communication" },
  { key: "alerts", label: "Alerts" },
  { key: "checkinoptions", label: "Check-in options" },
  { key: "url", label: "Event link" },
  { key: "seo", label: "SEO & Sharing" },
  { key: "localization", label: "Localization" },
  { key: "visibility", label: "Visibility" },
  { key: "timezone", label: "Time-zone" },
  { key: "hybrid", label: "Hybrid Mode" },
];

const BY_KEY = new Map(SCREENS.map((screen) => [screen.key, screen]));

export const findScreen = (key) => BY_KEY.get(key) || null;

// Parts of the page, by block type, and the section that edits each. Anything else on the page belongs to Page design.
const EDITORS = {
  top: "basics",
  about: "description",
  expect: "highlights",
  schedule: "schedule",
  location: "location",
  guests: "guests",
  sponsors: "sponsors",
  faq: "faq",
  infographics: "infographics",
  register: "tickets",
  goodtoknow: "basics",
  atregistration: "questions",
  guidelines: "guidelines",
};

export const editorFor = (part) => EDITORS[part] || "design";
