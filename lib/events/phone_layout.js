// The rules behind the phone version of the Spotlight layout, kept free of React so they can be tested.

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

const CONDENSED = /oswald|bebas|anton|gothic|condensed|narrow|fjalla|teko|pathway/i;

export function isCondensed(theme) {
  const font = theme?.font || {};
  return font.heading === "custom" && CONDENSED.test(font.headingFamily || "");
}

// ponytail: font size from an average letter width per font class, measure the rendered text if a font ever overflows.
export function titleFontSize(lines, theme) {
  const em = isCondensed(theme) ? 0.52 : theme?.headingUpper ? 0.72 : 0.6;
  const longest = Math.max(
    1,
    ...lines.map((l) => (l.length <= 14 ? l.length : Math.max(...l.split(/\s+/).map((w) => w.length)))),
  );
  const total = lines.join(" ").length;
  const cap = total <= 28 ? 72 : total <= 50 ? 48 : 36;
  return `min(${cap}px, calc((100vw - 40px) / ${(longest * em).toFixed(2)}))`;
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

const RANK = {
  schedule: 0,
  guests: 2,
  about: 3,
  expect: 4,
  infographics: 5,
  sponsors: 6,
  location: 7,
  faq: 8,
};

// Splits the page around tickets: what's on comes first, the rest follows. Free-form blocks stay behind the section they follow.
export function phoneOrder(blocks) {
  let rank = -1;
  const ranked = blocks
    .filter((b) => b.type !== "whosgoing")
    .map((block, i) => {
      if (block.type in RANK) rank = RANK[block.type];
      return { block, rank, i };
    })
    .sort((a, b) => a.rank - b.rank || a.i - b.i);
  return {
    before: ranked.filter((r) => r.rank <= 0).map((r) => r.block),
    after: ranked.filter((r) => r.rank > 0).map((r) => r.block),
  };
}
