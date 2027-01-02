import { phoneKey } from "./phone_design.js";

// The rules behind the phone versions of the event layouts, kept free of React so they can be tested.

const VS = /\s+(?=vs\.?\s)/i;

// "UFC 333: Volkanovski vs Evloev" becomes a small line above the lines set large.
export function splitTitle(name) {
  const text = String(name || "").trim();
  const cut = text.indexOf(": ");
  const hasKicker = cut > 0 && cut <= 24;
  return {
    kicker: hasKicker ? text.slice(0, cut) : "",
    lines: (hasKicker ? text.slice(cut + 2) : text).split(VS),
  };
}

// The event's name, or the shorter one the organiser gave phones.
export const phoneTitle = ({ phone, event }) => phone?.title || String(event.name || "");

const CONDENSED = /oswald|bebas|anton|gothic|condensed|narrow|fjalla|teko|pathway/i;

export function isCondensed(theme) {
  const font = theme?.font || {};
  return font.heading === "custom" && CONDENSED.test(font.headingFamily || "");
}

// The smallest a title gets when an organiser scales it down.
const SMALLEST_TITLE = 22;

// ponytail: font size from an average letter width per font class, measure the rendered text if a font ever overflows.
// `scale` is the organiser's own size: down shrinks the title, up only raises the cap, so the longest word still fits the screen.
export function titleFontSize(lines, theme, { cap = 72, inset = 40, scale = 1 } = {}) {
  const em = isCondensed(theme) ? 0.52 : theme?.headingUpper ? 0.72 : 0.6;
  const longest = Math.max(
    1,
    ...lines.map((l) => (l.length <= 14 ? l.length : Math.max(...l.split(/\s+/).map((w) => w.length)))),
  );
  const total = lines.join(" ").length;
  const size = Math.min(cap, total <= 28 ? 72 : total <= 50 ? 48 : 36);
  const fitted = `min(${Math.round(size * scale)}px, calc((100vw - ${inset}px) / ${((longest * em) / Math.min(1, scale)).toFixed(2)}))`;
  return scale < 1 ? `max(${Math.min(SMALLEST_TITLE, size)}px, ${fitted})` : fitted;
}

// A name broken into short lines of similar length, each set as wide as the page.
export function posterLines(name) {
  const { kicker, lines } = splitTitle(name);
  return [kicker, ...lines].filter(Boolean).flatMap((text) => {
    const words = text.split(/\s+/);
    const width = Math.max(12, ...words.map((w) => w.length));
    return words.reduce((out, word) => {
      const last = out.at(-1);
      if (last && last.length + 1 + word.length <= width) out[out.length - 1] = `${last} ${word}`;
      else out.push(word);
      return out;
    }, []);
  });
}

// "Category 1 — Cageside centre" becomes its two halves; a name without a dash keeps an empty second half.
export function splitDash(text) {
  const [a, ...b] = String(text || "").split(/\s+[—–]\s+/);
  return [a, b.join(", ")];
}

// The first sentence, when it is short enough to stand alone, and everything after it.
export function splitLead(text) {
  const all = String(text || "").trim();
  const m = /^([\s\S]{6,110}?[^\s.]{3,}[.!?])\s+(?=\S)/.exec(all);
  if (m) return { lead: m[1].replace(/\.$/, ""), rest: all.slice(m[0].length) };
  return all.length <= 110 ? { lead: all.replace(/\.$/, ""), rest: "" } : { lead: "", rest: all };
}

const LABEL = /^([A-Z][A-Z0-9 &-]{2,30}):\s+(.+)$/;

// Reads a session title: "MAIN EVENT: A vs B" has a label, two lines and, when they are guests with photos, two faces.
export function parseSession(slot, guests = []) {
  const raw = String(slot?.title || "");
  const m = LABEL.exec(raw);
  const title = m ? m[2] : raw;
  return {
    slot,
    title,
    label: m ? m[1].charAt(0) + m[1].slice(1).toLowerCase() : "",
    lines: title.split(VS),
    faces: guests
      .filter((g) => g?.name && g.image && title.includes(g.name))
      .sort((a, b) => title.indexOf(a.name) - title.indexOf(b.name))
      .slice(0, 2),
  };
}

const isHeadline = (s) => Boolean(s.label) && s.faces.length === 2;

// Sessions share a group when neighbours carry the same track; speakers in that field don't make groups.
function groupSessions(sessions) {
  const groups = [];
  for (const s of sessions) {
    const name = String(s.slot.by || "").trim();
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.items.push(s);
    else groups.push({ name, items: [s] });
  }
  const names = new Set(groups.map((g) => g.name));
  const real =
    groups.length > 1 &&
    names.size === groups.length &&
    !names.has("") &&
    groups.length * 2 <= sessions.length;
  return real ? groups : [{ name: "", items: sessions }];
}

// `order`: "time", "latest", or "auto" — latest first only when the schedule has a billed headliner.
export function arrangeSchedule(items, guests = [], order = "auto") {
  const sessions = (Array.isArray(items) ? items : []).map((s) => parseSession(s, guests));
  const latest = order === "latest" || (order !== "time" && sessions.some(isHeadline));
  const groups = groupSessions(sessions).map((g) => ({
    name: g.name,
    start: g.items[0]?.slot.time || "",
    items: order === "latest" || (latest && g.items.some((s) => s.faces.length)) ? [...g.items].reverse() : g.items,
  }));
  if (!latest) return { lead: null, after: [], groups };

  groups.reverse();
  const home = groups.find((g) => g.items.some(isHeadline));
  if (!home) return { lead: null, after: [], groups };
  const lead = home.items.find(isHeadline);
  const rest = home.items.filter((s) => s !== lead);
  if (!home.name) return { lead, after: [], groups: [{ ...home, items: rest }] };
  return { lead, after: rest, groups: groups.filter((g) => g !== home) };
}

const ORDER = ["schedule", "speakers", "guests", "about", "expect", "ondemand", "infographics", "sponsors", "location", "stays", "faq"];

// Splits the page around tickets. `lead` names what comes first, tickets included; the rest follows in the usual order.
// Free-form blocks stay behind the section they follow.
export function phoneOrder(blocks, lead = ["schedule", "tickets"]) {
  const order = [...lead, ...ORDER.filter((type) => !lead.includes(type))];
  const tickets = order.indexOf("tickets");
  let rank = -1;
  const ranked = blocks
    .filter((b) => b.type !== "whosgoing")
    .map((block, i) => {
      if (order.includes(block.type)) rank = order.indexOf(block.type);
      return { block, rank, i };
    })
    .sort((a, b) => a.rank - b.rank || a.i - b.i);
  // With tickets leading, nothing goes above them.
  const above = (r) => tickets > 0 && r.rank < tickets;
  return {
    before: ranked.filter(above).map((r) => r.block),
    after: ranked.filter((r) => !above(r)).map((r) => r.block),
  };
}

// What each layout puts first on a phone, tickets included.
export const PHONE_LEADS = {
  classic: ["about", "tickets"],
  luma: ["tickets", "about"],
  anchored: ["about", "schedule", "tickets"],
  agenda: ["schedule", "tickets"],
  appshell: ["about", "schedule", "tickets"],
  spotlight: ["schedule", "tickets"],
  split: ["about", "tickets"],
  glass: ["about", "schedule", "tickets"],
  gallery: ["about", "tickets"],
  marquee: ["guests", "schedule", "tickets"],
  magazine: ["about", "expect", "tickets"],
  poster: ["schedule", "guests", "tickets"],
  showcase: ["about", "guests", "tickets"],
  landing: ["about", "expect", "infographics", "tickets"],
  zigzag: ["about", "expect", "schedule", "tickets"],
  bento: ["tickets", "schedule"],
  checkout: ["tickets"],
  boxoffice: ["tickets"],
  stack: ["tickets", "about"],
};

// The whole phone page from first to last, with the tickets and the photos in it. `order` is the organiser's own; a section
// it doesn't name stays right behind the one it usually follows.
export function phoneSequence(blocks, { layout = "classic", order = [], gallery = false } = {}) {
  const { before, after } = phoneOrder(blocks, PHONE_LEADS[layout] || PHONE_LEADS.classic);
  const usual = [...before, ...(gallery ? [{ id: "gallery", type: "gallery" }] : []), { id: "tickets", type: "tickets" }, ...after];
  const out = [...new Set(order)].map((key) => usual.find((block) => phoneKey(block) === key)).filter(Boolean);
  if (!out.length) return usual;
  const listed = new Set(out);
  usual.forEach((block, i) => {
    if (!listed.has(block)) out.splice(i ? out.indexOf(usual[i - 1]) + 1 : 0, 0, block);
  });
  return out;
}
