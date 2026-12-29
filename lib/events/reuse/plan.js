import { openItems, readPath, syncCheck, writePath } from "../draft_check.js";
import { dayGap, dayNumber, isDated, moveDate, showDate } from "./dates.js";
import { placeOf } from "./places.js";

// Turns last time's settings into this time's: moves every date by the same gap and lists each old date, price, link and mention to confirm.

// Records of when something happened, not plans for the event.
const STAMPS = /^(created|updated|imported|saved|sent|published|fetched|fired|checked|uploaded|captured)(At|On)$/;
const PRICE_KEYS = new Set(["price", "priceDelta", "amount"]);
const NOT_TEXT = /^(id|key|type|presetKey|src|path)$|Id$|Key$/;
const NOT_LINK = /image|logo|photo|avatar|cover|favicon|font|face|background|thumb|source|clip|^src$/i;
const FILE_LINK = /\.(png|jpe?g|webp|gif|svg|avif|woff2?|ttf|otf|mp4|webm)(\?|#|$)/i;
const LINK = /https?:\/\/[^\s"'<>)\]]+/gi;
// Fields that hold nothing but a link, which people also type as "zoom.us/j/1", "/offers" or "mailto:...".
const LINK_KEY = /^(url|link|href|website)$|(Url|Link|Href)$/;
const SHORT_LINK = /^(?:\/|mailto:|tel:|[^\s/.@#{(]+\.[^\s.])\S*$/i;
const NOT_COMPARED = { sponsorship: new Set(["fills"]) };

const WHEN = { startAt: "starts", endAt: "ends", start: "starts", end: "ends", startsAt: "starts", ends: "ends", deadline: "deadline", doorsOpen: "doors open" };
const GROUP_ORDER = ["Needs your answer", "Dates", "Prices", "Links", "Old dates in your text", "Kept from last time"];
const LISTS = [
  ["guests", "person", "people"],
  ["speakerIds", "speaker", "speakers"],
  ["accessCodes", "code", "codes"],
  ["alerts", "alert", "alerts"],
];
// Offers stored as something other than a plain price: [setting, field, what to add to its name, how to show it].
const OFFERS = [
  ["earlybird", "percent", "", (value, money, settings) => (settings.mode === "flat" ? "" : `${value}% off`)],
  ["groupPurchase", "discountPercent", "", (value) => `${value}% off`],
  ["donation", "suggestedAmounts", " (suggested)", (value, money) => [].concat(value).map(money).join(", ")],
  ["donation", "minAmount", " (minimum)", (value, money) => money(value)],
];

const words = (key) => key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const titleOf = (node) => [node?.name, node?.title, node?.label, node?.q].find((v) => typeof v === "string" && v.trim()) || "";
const step = (item, index) => (item && typeof item === "object" && item.id != null ? `#${item.id}` : String(index));
const listOf = (value) => (Array.isArray(value) ? value : []);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const short = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

export function priceText(amount, currency = "usd") {
  const code = /^[a-z]{3}$/i.test(currency || "") ? currency.toUpperCase() : "USD";
  const whole = Number.isInteger(Number(amount));
  return new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: whole ? 0 : 2 }).format(Number(amount));
}

// Finds the old day and month, the day written as numbers, and the old year unless the new date is in it too.
function oldDatePattern(date, newDate) {
  const day = dayNumber(date);
  if (day === null) return null;
  const at = new Date(day * 86_400_000);
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(at);
  // "Sep", "Sept" and "September".
  const name = `${month.slice(0, 3)}(?:${month.slice(3, 4)}(?:${month.slice(4)})?)?`;
  const nth = "(?:st|nd|rd|th)?";
  const number = `0?${at.getUTCDate()}${nth}`;
  // The rest of "12-13 September" or "12th to 14th September".
  const onwards = `(?:\\s*(?:[-–—/&,]|to|and)\\s*\\d{1,2}${nth})*`;
  const parts = [date.slice(0, 10), `${number}${onwards}\\s+(?:of\\s+)?${name}`, `${name}\\.?\\s+${number}`];
  const year = String(at.getUTCFullYear());
  if (year !== String(newDate || "").slice(0, 4)) parts.push(year);
  return new RegExp(`\\b(?:${parts.join("|")})\\b`, "gi");
}

// The words around every hit, with overlapping pieces joined up.
function around(text, hits) {
  const pieces = [];
  for (const [index, length] of hits) {
    const from = Math.max(0, index - 40);
    const to = index + length + 40;
    const last = pieces[pieces.length - 1];
    if (last && from <= last.to) last.to = to;
    else pieces.push({ from, to });
  }
  return pieces.map(({ from, to }) => `${from > 0 ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "…" : ""}`).join(" ");
}

function linksIn(text, key) {
  const found = [...text.matchAll(LINK)].map(([url]) => url.replace(/[.,;:!?]+$/, ""));
  const typed = text.trim();
  if (!found.length && LINK_KEY.test(key) && SHORT_LINK.test(typed)) found.push(typed);
  return [...new Set(found)].filter((url) => !FILE_LINK.test(url));
}

// When a shared ticket type sells, or null when it has no window or the window reaches the new event.
function strayWindow(config, date, now) {
  const sales = config?.sales?.mode === "window" ? config.sales : {};
  const opens = [sales.startAt, config?.visibility === "scheduled" ? config.onSaleAt : ""].filter(isDated).sort().pop() || "";
  const closes = isDated(sales.endAt) ? sales.endAt : "";
  if (!opens && !closes) return null;
  if (date && opens.slice(0, 10) <= date && (!closes || closes.slice(0, 10) >= date)) return null;
  const value = closes ? `${opens ? `${showDate(opens)} to` : "Until"} ${showDate(closes)}` : `From ${showDate(opens)}`;
  return { value, ended: Boolean(closes) && closes.slice(0, 10) < now.slice(0, 10) };
}

// "Summer Gala 2026" moved to 2027 becomes "Summer Gala 2027"; a copy without a date yet says it's a copy.
export function nextName(name, oldDate, newDate, { copy = false } = {}) {
  const from = String(oldDate || "").slice(0, 4);
  const to = String(newDate || "").slice(0, 4);
  if (copy && !to) return String(name).endsWith("(copy)") ? String(name) : `${name} (copy)`;
  return from && to && from !== to ? String(name).replace(new RegExp(`\\b${from}\\b`, "g"), to) : String(name);
}

// A draft that never got its date still has the old ones cleared: put them back, with the date they belong to, so a copy of it starts from the same place.
function restoreCleared(event, metadata, check) {
  if (event.date || !check?.from?.date) return { event, metadata };
  const cleared = openItems(check).filter((item) => item.old && readPath(metadata, item.path) === "");
  return {
    event: { ...event, date: check.from.date },
    metadata: cleared.reduce((next, item) => writePath(next, item.path, item.old), metadata),
  };
}

// Open items of the copied draft that the copy's own list doesn't cover, such as a date from two events ago still in the text.
function carryOver(check, items, saved) {
  const covered = (old) => items.some((item) => item.path.join("/") === old.path?.join("/") && (!old.find || old.find.every((part) => item.find?.includes(part))));
  const left = openItems(check).filter((item) => !covered(item));
  return openItems(syncCheck({ items: left }, saved)).map((item, i) => ({ ...item, id: `kept:${item.id}:${i}` }));
}

// `id` and `name` are the new event's; `ticketTypes` are the shared ticket types its tickets use; `check` is the copied event's own checklist.
export function planReuse({ event: source, metadata: stored, ticketTypes = [], check = null }, { id = "", name = "", date = "", now = new Date().toISOString() } = {}) {
  const { event, metadata } = restoreCleared(source, stored, check);
  const gap = dayGap(event.date, date);
  const mention = oldDatePattern(event.date, date);
  const currency = metadata?.payments?.currency;
  const money = (amount) => priceText(amount, currency);
  const items = [];
  const add = (group, place, path, { label, value, ...rest }) =>
    items.push({
      id: `${group}:${path.join("/")}:${items.length}`, group, mark: "carried", state: "open", blocking: true,
      section: path.includes("releases") ? "releases" : place[1], path, label: short(label, 120), value: short(value, 300), ...rest,
    });

  // The past event's own pages become the new event's.
  const relink = (text) => (id && text.includes(event.id) ? (text === event.id ? id : text.replaceAll(`/e/${event.id}`, `/e/${id}`)) : text);

  const readText = (text, key, path, place, title, linkable) => {
    const label = title ? `${place[0]}: ${title}` : place[0];
    if (linkable) {
      const links = linksIn(text, key).filter((url) => !id || !url.includes(`/e/${id}`));
      for (const url of links) add("Links", place, path, { label, value: url, find: [url.slice(0, 500)] });
      const at = text.replace(LINK, (url) => (FILE_LINK.test(url) ? " ".repeat(url.length) : url)).indexOf(event.id);
      if (at !== -1 && !links.some((url) => url.includes(event.id))) {
        add("Links", place, path, { label, value: around(text, [[at, event.id.length]]), note: "Still points at your past event", find: [event.id] });
      }
    }
    if (!mention || NOT_TEXT.test(key) || /^https?:\/\/\S+$/i.test(text)) return;
    const hits = [...text.matchAll(mention)];
    if (!hits.length) return;
    add("Old dates in your text", place, path, {
      label,
      value: around(text, hits.map((hit) => [hit.index, hit[0].length])),
      ...(hits.length > 1 ? { note: `${hits.length} mentions` } : null),
      find: [...new Set(hits.map((hit) => hit[0]))],
    });
  };

  // Every item keeps its old date, so moveWaiting can work from it. Without a gap the date is cleared and stays unanswered until then.
  const readDate = (old, key, path, { place, title }) => {
    const label = path.length > 1 ? `${place[0]}${title ? `: ${title}` : ""} (${WHEN[key] || words(key)})` : place[0];
    const was = `Was ${showDate(old)}`;
    const moved = moveDate(old, gap);
    if (gap !== null) add("Dates", place, path, { label, value: showDate(moved), note: was, old, was: moved });
    else {
      const note = event.date ? `${was}. It moves when you pick the event date.` : `${was}. Left empty, it sets no limit.`;
      add("Dates", place, path, { label, value: "No date", mark: "needed", optional: !event.date, note, old, was: "" });
    }
    return moved;
  };

  // Rebuilds the settings with moved dates, collecting what to confirm on the way.
  const walk = (node, path, ctx) => {
    const key = path[path.length - 1] ?? "";
    if (typeof node === "string") {
      if (isDated(node)) return STAMPS.test(key) ? node : readDate(node, key, path, ctx);
      const text = relink(node);
      readText(text, key, path, ctx.place, ctx.title, ctx.linkable && !NOT_LINK.test(key));
      return text;
    }
    if (Array.isArray(node)) return node.map((item, i) => walk(item, [...path, step(item, i)], ctx));
    if (node && typeof node === "object") {
      const title = titleOf(node) || ctx.title;
      const next = Object.fromEntries(Object.entries(node).map(([k, value]) => {
        if (PRICE_KEYS.has(k) && Number(value) > 0) {
          add("Prices", ctx.place, [...path, k], { label: `${ctx.place[0]}${title ? `: ${title}` : ""}`, value: money(value), was: value });
          return [k, value];
        }
        if (NOT_COMPARED[path[0]]?.has(k)) return [k, value];
        return [k, walk(value, [...path, k], { ...ctx, title, linkable: ctx.linkable && !NOT_LINK.test(k) })];
      }));
      // A wave opened by hand last time waits to be opened again.
      return path[path.length - 2] === "releases" ? { ...next, released: false } : next;
    }
    return node;
  };

  if (!date) {
    items.push({ id: "date", group: "Needs your answer", label: "Event date", mark: "needed", state: "open", blocking: true, section: "location", path: ["date"], was: "", input: "date" });
  }
  readText(name, "name", ["name"], placeOf("name"), "", false);
  if (name.endsWith("(copy)")) add("Kept from last time", placeOf("name"), ["name"], { label: placeOf("name")[0], value: name, find: ["(copy)"] });
  const summary = relink(event.summary || "");
  readText(summary, "summary", ["summary"], placeOf("summary"), "", true);
  const next = Object.fromEntries(Object.entries(metadata || {}).map(([key, value]) =>
    [key, walk(value, [key], { place: placeOf(key), title: "", linkable: true })]));

  for (const [key, field, suffix, show] of OFFERS) {
    const value = next[key]?.[field];
    const text = [].concat(value ?? 0).some((n) => Number(n) > 0) ? show(value, money, next[key]) : "";
    if (text) add("Prices", placeOf(key), [key, field], { label: `${placeOf(key)[0]}${suffix}`, value: text, was: value });
  }

  for (const [key, one, many] of LISTS) {
    const n = listOf(next[key]).length;
    if (n) add("Kept from last time", placeOf(key), [key, "length"], { label: placeOf(key)[0], value: count(n, one, many), was: n });
  }
  for (const [i, ticket] of listOf(next.tickets).entries()) {
    const label = `Tickets: ${ticket?.name || "Ticket"}`;
    const codes = listOf(ticket?.discountIds).length;
    if (codes) add("Kept from last time", placeOf("tickets"), ["tickets", step(ticket, i), "discountIds", "length"], { label, value: count(codes, "discount code", "discount codes"), was: codes });
    const type = ticketTypes.find((t) => t.id === ticket?.ticketTypeId);
    const stray = type && strayWindow(type.config, date, now);
    if (stray) {
      const note = `Set on the ticket type ${type.name || "Untitled"}, which other events may use.${stray.ended ? " These sales have ended." : ""}`;
      add("Dates", placeOf("tickets"), ["tickets", step(ticket, i), "ticketTypeId"], { label: `${label} (sales window)`, value: stray.value, note, was: ticket.ticketTypeId });
    }
  }
  if (next.access?.password && next.access.passwordValue) {
    add("Kept from last time", placeOf("access"), ["access", "passwordValue"], { label: placeOf("access")[0], value: "Same as last time", was: next.access.passwordValue });
  }
  for (const [i, spot] of listOf(next.sponsorship?.spots).entries()) {
    const n = listOf(spot?.fills).length;
    if (n) add("Kept from last time", placeOf("sponsorship"), ["sponsorship", "spots", step(spot, i), "fills", "length"], { label: `Sponsors: ${spot.name || "Spot"}`, value: count(n, "sponsor", "sponsors"), was: n });
  }

  items.push(...carryOver(check, items, { ...next, name, date, summary }));
  items.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  return {
    summary,
    metadata: next,
    // `events` is every event this one's pictures may still belong to.
    check: {
      version: 1, source: "reuse", createdAt: now, final: "open", items,
      from: { id: event.id, name: event.name, date: event.date || "", events: [...new Set([event.id, ...listOf(check?.from?.events)])] },
    },
  };
}

// Open items whose old date hasn't moved as far as the event has: it got its date later, or that date was changed.
export function waitingDates(check, event) {
  const gap = dayGap(check?.from?.date, event?.date);
  return gap === null ? [] : (check.items || []).filter((item) => item.old && item.state === "open" && moveDate(item.old, gap) !== item.was);
}

// Fills those dates in by the gap the event itself moved; returns the settings to save together with the checklist.
export function moveWaiting(check, event) {
  const waiting = new Set(waitingDates(check, event));
  if (!waiting.size) return { draftCheck: check };
  const gap = dayGap(check.from.date, event.date);
  const patch = {};
  const items = check.items.map((item) => {
    if (!waiting.has(item)) return item;
    const { optional, ...rest } = item;
    const [key, ...path] = item.path;
    const moved = moveDate(item.old, gap);
    patch[key] = writePath(patch[key] ?? event[key], path, moved);
    return { ...rest, mark: "carried", value: showDate(moved), note: `Was ${showDate(item.old)}`, was: moved };
  });
  return { ...patch, draftCheck: { ...check, items } };
}
