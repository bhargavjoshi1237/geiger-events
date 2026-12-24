// What search engines and link previews are told about an event page. Pure.

import { eventEnd } from "../guest_emails/alerts.js";
import { eventStart } from "../push/server/time.js";
import { publicEventUrl } from "./public_url.js";

const NOINDEX = { index: false, follow: false };
const clip = (value, max) => {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};
const image = (event) => [event.seo?.image, event.coverUrl].find((url) => /^https:\/\//i.test(String(url || "")));

// Whether search engines may list the page: only a public, open event whose organizer allows it.
export const isIndexable = (event) => Boolean(event?.id) && !event.locked && event.visibility === "Public" && event.access?.indexing !== false;

// Next metadata for /e/[id] and the pages under it. `event` is the normalized public event, or null.
export function eventMetadata(event, { path = "", label = "" } = {}) {
  if (!event) return { title: "Event not found · Geiger Events", robots: NOINDEX };
  if (event.locked) return { title: event.locked === "password" ? "Password needed · Geiger Events" : "Private event · Geiger Events", description: "", robots: NOINDEX };
  const site = event.pageDesign?.mode && event.pageDesign.mode !== "standard" ? event.pageDesign.theme?.source?.siteName || "" : "";
  const title = clip(event.seo?.title, 70) || [event.name || "Event", site].filter(Boolean).join(" — ");
  const description = clip(event.seo?.description || event.summary, 200);
  const url = `${publicEventUrl(event.id)}${path}`;
  const cover = image(event);
  const full = label ? `${label} · ${title}` : title;
  return {
    title: full,
    description,
    alternates: { canonical: url },
    robots: isIndexable(event) ? { index: true, follow: true } : NOINDEX,
    openGraph: { type: "website", title: full, description, url, ...(cover ? { images: [{ url: cover }] } : {}) },
    twitter: { card: cover ? "summary_large_image" : "summary", title: full, description, ...(cover ? { images: [cover] } : {}) },
  };
}

// schema.org details for an indexable event, or null. `row` is the table-shaped row the server read.
export function eventStructuredData(event, row) {
  if (!isIndexable(event) || !event.date) return null;
  const { start, hasTime } = eventStart(row);
  if (!start) return null;
  const end = hasTime && event.endTime ? eventEnd(row) : null;
  const online = event.type === "Online";
  const place = {
    "@type": "Place",
    name: event.venue || event.city || "To be announced",
    address: [event.address, event.city].filter(Boolean).join(", ") || event.venue || "To be announced",
  };
  const virtual = { "@type": "VirtualLocation", url: publicEventUrl(event.id) };
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.name,
    description: clip(event.seo?.description || event.summary, 500) || undefined,
    startDate: hasTime ? start.toISOString() : event.date,
    endDate: end && end > start ? end.toISOString() : undefined,
    eventStatus: `https://schema.org/${event.status === "Cancelled" ? "EventCancelled" : "EventScheduled"}`,
    eventAttendanceMode: `https://schema.org/${online ? "Online" : event.type === "Hybrid" ? "Mixed" : "Offline"}EventAttendanceMode`,
    location: online ? virtual : event.type === "Hybrid" ? [place, virtual] : place,
    image: image(event) ? [image(event)] : undefined,
    organizer: event.organizer ? { "@type": "Organization", name: event.organizer } : undefined,
    url: publicEventUrl(event.id),
  };
}
