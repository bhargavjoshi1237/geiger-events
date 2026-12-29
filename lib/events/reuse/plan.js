import { dayGap, dayNumber, isDated, moveDate, showDate } from "./dates.js";
import { placeOf } from "./places.js";

// Turns last time's settings into this time's: moves every date by the same gap and lists each old date, price, link and mention to confirm.

// Records of when something happened, not plans for the event.
const STAMPS = /^(created|updated|imported|saved|sent|published|fetched|fired|checked|uploaded)(At|On)$/;
const PRICE_KEYS = new Set(["price", "priceDelta", "amount"]);
const NOT_TEXT = /^(id|key|type|presetKey|src|path)$|Id$|Key$/;
const NOT_LINK = /image|logo|photo|avatar|cover|favicon|font|face|background|thumb|source|clip|^src$/i;
const FILE_LINK = /\.(png|jpe?g|webp|gif|svg|avif|woff2?|ttf|otf|mp4|webm)(\?|#|$)/i;
const LINK = /https?:\/\/[^\s"'<>)\]]+/gi;
const NOT_COMPARED = { sponsorship: new Set(["fills"]) };

const WHEN = { startAt: "starts", endAt: "ends", start: "starts", end: "ends", startsAt: "starts", ends: "ends", deadline: "deadline", doorsOpen: "doors open" };
const GROUP_ORDER = ["Needs your answer", "Dates", "Prices", "Links", "Old dates in your text", "Kept from last time"];
const LISTS = [
  ["guests", "people", (list) => list.length],
  ["accessCodes", "codes", (list) => list.length],
  ["alerts", "alerts", (list) => list.length],
];

const words = (key) => key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const titleOf = (node) => [node?.name, node?.title, node?.label, node?.q].find((v) => typeof v === "string" && v.trim()) || "";
const step = (item, index) => (item && typeof item === "object" && item.id != null ? `#${item.id}` : String(index));

export function priceText(amount, currency = "usd") {
  const code = /^[a-z]{3}$/i.test(currency || "") ? currency.toUpperCase() : "USD";
  const whole = Number.isInteger(Number(amount));
  return new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: whole ? 0 : 2 }).format(Number(amount));
}

// Finds the old year, or the old day and month, inside text.
function oldDatePattern(date, newDate) {
  const day = dayNumber(date);
  if (day === null) return null;
  const at = new Date(day * 86_400_000);
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(at);
  const name = month.length > 3 ? `${month.slice(0, 3)}(?:${month.slice(3)})?` : month;
  const number = `${at.getUTCDate()}(?:st|nd|rd|th)?`;
  const parts = [`${number}\\s+(?:of\\s+)?${name}`, `${name}\\.?\\s+${number}`];
  const year = String(at.getUTCFullYear());
  if (year !== String(newDate || "").slice(0, 4)) parts.push(year);
  return new RegExp(`\\b(?:${parts.join("|")})\\b`, "i");
}

function snippet(text, index) {
  const from = Math.max(0, index - 40);
  const part = text.slice(from, index + 60).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${part}${index + 60 < text.length ? "…" : ""}`;
}

// "Summer Gala 2026" moved to 2027 becomes "Summer Gala 2027".
export function nextName(name, oldDate, newDate) {
  const from = String(oldDate || "").slice(0, 4);
  const to = String(newDate || "").slice(0, 4);
  return from && to && from !== to ? String(name).replace(new RegExp(`\\b${from}\\b`, "g"), to) : String(name);
}

export function planReuse({ event, metadata }, { date = "", now = new Date().toISOString() } = {}) {
  const gap = dayGap(event.date, date);
  const mention = oldDatePattern(event.date, date);
  const currency = metadata?.payments?.currency;
  const items = [];
  const links = new Set();
  const add = (group, place, path, patch) =>
    items.push({ id: `${group}:${path.join("/")}:${items.length}`, group, mark: "carried", state: "open", blocking: true, section: place[1], path, ...patch });

  const readText = (text, key, path, place, title, linkable) => {
    const label = title ? `${place[0]}: ${title}` : place[0];
    if (linkable) {
      for (const [found] of text.matchAll(LINK)) {
        const url = found.replace(/[.,;:!?]+$/, "");
        if (links.has(url) || FILE_LINK.test(url)) continue;
        links.add(url);
        add("Links", place, path, { label, value: url, was: text });
      }
    }
    const hit = NOT_TEXT.test(key) || /^https?:\/\/\S+$/i.test(text) ? null : mention?.exec(text);
    if (hit) add("Old dates in your text", place, path, { label, value: snippet(text, hit.index), was: text });
  };

  // Rebuilds the settings with moved dates, collecting what to confirm on the way.
  const walk = (node, path, ctx) => {
    const key = path[path.length - 1] ?? "";
    if (typeof node === "string") {
      if (isDated(node)) {
        if (STAMPS.test(key)) return node;
        const moved = moveDate(node, gap);
        const what = path.length > 1 ? `${ctx.place[0]}${ctx.title ? `: ${ctx.title}` : ""} (${WHEN[key] || words(key)})` : ctx.place[0];
        add("Dates", ctx.place, path, { label: what, value: showDate(moved) || "No date", note: `Was ${showDate(node)}`, was: moved });
        return moved;
      }
      readText(node, key, path, ctx.place, ctx.title, ctx.linkable && !NOT_LINK.test(key));
      return node;
    }
    if (Array.isArray(node)) return node.map((item, i) => walk(item, [...path, step(item, i)], ctx));
    if (node && typeof node === "object") {
      const title = titleOf(node) || ctx.title;
      return Object.fromEntries(Object.entries(node).map(([k, value]) => {
        if (PRICE_KEYS.has(k) && Number(value) > 0) {
          add("Prices", ctx.place, [...path, k], { label: `${ctx.place[0]}${title ? `: ${title}` : ""}`, value: priceText(value, currency), was: value });
          return [k, value];
        }
        if (NOT_COMPARED[path[0]]?.has(k)) return [k, value];
        return [k, walk(value, [...path, k], { ...ctx, title, linkable: ctx.linkable && !NOT_LINK.test(k) })];
      }));
    }
    return node;
  };

  if (!date) {
    items.push({ id: "date", group: "Needs your answer", label: "Event date", mark: "needed", state: "open", blocking: true, section: "location", path: ["date"], was: "", input: "date" });
  }
  if (event.summary) readText(event.summary, "summary", ["summary"], placeOf("summary"), "", true);
  const next = Object.fromEntries(Object.entries(metadata || {}).map(([key, value]) =>
    [key, walk(value, [key], { place: placeOf(key), title: "", linkable: true })]));

  for (const [key, noun, count] of LISTS) {
    const n = Array.isArray(next[key]) ? count(next[key]) : 0;
    if (n) add("Kept from last time", placeOf(key), [key, "length"], { label: placeOf(key)[0], value: `${n} ${n === 1 ? noun.replace(/people/, "person").replace(/s$/, "") : noun}`, was: n });
  }
  const spots = Array.isArray(next.sponsorship?.spots) ? next.sponsorship.spots : [];
  for (const [i, spot] of spots.entries()) {
    const n = Array.isArray(spot?.fills) ? spot.fills.length : 0;
    if (n) add("Kept from last time", placeOf("sponsorship"), ["sponsorship", "spots", step(spot, i), "fills", "length"], { label: `Sponsors: ${spot.name || "Spot"}`, value: `${n} ${n === 1 ? "sponsor" : "sponsors"}`, was: n });
  }

  items.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  return {
    metadata: next,
    check: { version: 1, source: "reuse", from: { id: event.id, name: event.name }, createdAt: now, final: "open", items },
  };
}
