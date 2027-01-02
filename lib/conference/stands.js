import { toEmbed } from "../video-embed.js";
import { cleanLink } from "./input.js";

// What guests see about sponsors and exhibitors. Pure: contact people, amounts, notes and leads never pass through here.

export const DEFAULT_EXPO_PAGE = { published: false, buttonLabel: "" };
export const expoPageOf = (event) => ({ ...DEFAULT_EXPO_PAGE, ...(event?.metadata?.expoPage && typeof event.metadata.expoPage === "object" ? event.metadata.expoPage : {}) });
const TIERS = ["Platinum", "Gold", "Silver", "Bronze", "Community"];

const text = (v) => String(v ?? "").trim();
const list = (v) => (Array.isArray(v) ? v : []);

// A video plays on the page only from YouTube, Vimeo or a plain video file; anything else is a link.
export function standVideo(raw) {
  const url = cleanLink(raw);
  if (!url) return null;
  const embed = toEmbed(url);
  if (embed.type === "iframe" && /^https:\/\/(www\.youtube-nocookie\.com|player\.vimeo\.com)\//.test(embed.src)) return embed;
  if (embed.type === "video" && /\.(mp4|webm|ogg|ogv|mov|m4v)(\?.*)?$/i.test(new URL(url).pathname)) return embed;
  return { type: "link", src: url };
}

const resourceOf = (r) => {
  if (r && typeof r === "object") return cleanLink(r.url) ? { label: text(r.label) || r.url, url: cleanLink(r.url) } : null;
  const raw = text(r);
  return raw ? { label: raw.replace(/^https?:\/\//, ""), url: /\.\w{2,}/.test(raw) && !/\s/.test(raw) ? cleanLink(raw) : "" } : null;
};

function standOf(row, extra = {}) {
  const c = row.config || {};
  const video = standVideo(c.videoUrl);
  return {
    id: row.id, name: text(row.name), logo: text(row.cover_url), description: text(c.description), website: cleanLink(c.website), tier: "", booths: [],
    cta: cleanLink(c.ctaUrl) ? { label: text(c.ctaLabel) || "Find out more", url: cleanLink(c.ctaUrl) } : null,
    video, resources: list(c.resources).map(resourceOf).filter(Boolean), reps: list(c.reps).map(text).filter(Boolean), ...extra,
  };
}

const filled = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v));

// Every stand at one event: confirmed sponsors, exhibitors with a live booth, and open sponsor rooms. A sponsor's own words win over the room's.
export function standsOf({ event, sponsors = [], exhibitors = [], rooms = [], packages = [], assignments = [] }) {
  const tierOf = new Map(packages.map((p) => [p.id, text(p.config?.tier)]));
  const live = assignments.filter((a) => a.event_id === event.id && !a.released_at && a.status !== "blocked");
  const code = (a) => text(a.booth?.code) || text(a.booth?.name);
  const mail = (v) => text(v).toLowerCase();
  const boothsFor = (email, id) => live.filter((a) => (id && a.id === id) || (email && mail(a.exhibitor_email) === email));
  const used = new Set();
  const stands = new Map();
  const attached = new Set(list(event.metadata?.sponsorIds));
  for (const s of sponsors.filter((x) => attached.has(x.id))) {
    const mine = boothsFor(mail(s.config?.contactEmail));
    mine.forEach((a) => used.add(a.id));
    stands.set(s.id, standOf(s, { kind: "sponsor", tier: tierOf.get(s.config?.packageId) || "", booths: mine.map(code).filter(Boolean) }));
  }
  for (const room of rooms.filter((r) => r.status === "Live" && r.config?.eventId === event.id)) {
    const own = stands.get(room.config.sponsorId);
    const view = standOf(room, { kind: "sponsor", tier: text(room.config.tier) });
    if (!own) stands.set(room.id, { ...view, name: text(room.config.sponsor) || view.name });
    else for (const key of ["description", "cta", "video", "resources", "reps", "tier"]) if (!filled(own[key])) own[key] = view[key];
  }
  for (const x of exhibitors.filter((e) => e.config?.eventId === event.id)) {
    const mine = boothsFor(mail(x.config.contactEmail), x.config.assignmentId).filter((a) => !used.has(a.id));
    if (!mine.length) continue;
    mine.forEach((a) => used.add(a.id));
    stands.set(x.id, standOf(x, { kind: "exhibitor", booths: mine.map(code).filter(Boolean) }));
  }
  // Booths without a page yet still show who's there, under the name they booked with.
  for (const a of live) {
    if (used.has(a.id) || !text(a.exhibitor_name)) continue;
    used.add(a.id);
    stands.set(a.id, { ...standOf({ id: a.id, name: a.exhibitor_name, config: {} }), kind: "exhibitor", booths: [code(a)].filter(Boolean), plain: true });
  }
  const rank = (s) => (s.kind === "sponsor" ? (TIERS.includes(s.tier) ? TIERS.indexOf(s.tier) : TIERS.length) : TIERS.length + 1);
  return [...stands.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
