// How large each kind of text on the event page is, in percent of its usual size. The page marks a text with `data-text`, and only the ones somebody changed are kept.

export const TEXT_SIZE = { min: 60, max: 180, step: 5 };

// What each name is called in the editor. A `-details` text is the lighter line that goes with the one before it.
export const TEXTS = {
  title: "Title",
  headings: "Section headings",
  tagline: "Tagline",
  facts: "Date and venue",
  "facts-details": "Time and address",
  host: "Host",
  about: "About text",
  expect: "Highlight titles",
  "expect-details": "Highlight details",
  schedule: "Session titles",
  "schedule-details": "Session details",
  guests: "Guest names",
  "guests-details": "Guest details",
  location: "Venue in Location",
  "location-details": "Address in Location",
  faq: "FAQ questions",
  "faq-details": "FAQ answers",
  tickets: "Ticket names",
  prices: "Ticket prices",
  "tickets-details": "Ticket details",
  "buy-bar": "Buy bar text",
  "buy-button": "Buy button",
  menu: "Section menu",
  tags: "Tags",
  cards: "Side card titles",
  rows: "List rows",
  "rows-details": "List row details",
  blocks: "Added block titles",
  "blocks-details": "Added block text",
  notes: "Small print",
};

// A phone has settings of its own for these two, because its title is fitted to the screen.
export const PHONE_OWN = { title: "titleSize", headings: "headingSize" };
// A phone page shows no tags and has no side column.
const COMPUTER_ONLY = new Set(["tags", "cards"]);

export const textNames = (page) => Object.keys(TEXTS).filter((name) => page !== "phone" || !(PHONE_OWN[name] || COMPUTER_ONLY.has(name)));

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
export const sizeFits = (value) => Number.isFinite(value) && value >= TEXT_SIZE.min && value <= TEXT_SIZE.max;

// Only sizes the page can use, whatever was stored.
export function resolveSizes(stored, page = "computer") {
  const from = isObject(stored) ? stored : {};
  return Object.fromEntries(textNames(page).filter((name) => typeof from[name] === "number" && sizeFits(from[name])).map((name) => [name, Math.round(from[name])]));
}

// The sizes with some of them changed. One that is back at `usual` isn't kept.
export function withSizes(stored, patch, page = "computer", usual = {}) {
  const next = { ...resolveSizes(stored, page), ...patch };
  return resolveSizes(Object.fromEntries(Object.entries(next).filter(([name, size]) => size !== (usual[name] ?? 100))), page);
}

// A phone uses the computer page's sizes, except where it has its own.
export const phoneSizes = (theme, phone) => resolveSizes({ ...resolveSizes(theme?.textSizes), ...phone?.textSizes }, "phone");

export const sizeLines = (sizes, page) => Object.entries(resolveSizes(sizes, page)).map(([name, size]) => `${TEXTS[name]} size: ${size}%`);

// Both versions of the page are sent at once, so each rule names the one it is for. `zoom` keeps line height in step with the letters, whatever unit they are set in.
const BY_TAG = { title: ':is(h1,[data-text="title"])', headings: ':is(h2:not([data-text] *),[data-text="headings"])' };
export const selectorOf = (name) => BY_TAG[name] ?? `[data-text="${name}"]`;
export const sizeCss = (sizes, page) => Object.entries(resolveSizes(sizes, page)).map(([name, size]) => `[data-page="${page}"] ${selectorOf(name)}{zoom:${size / 100}}`).join("");
