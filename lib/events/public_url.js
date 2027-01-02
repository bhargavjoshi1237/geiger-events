import { SUITE_ORIGIN } from "../desktop/config.js";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

// The address guests open. Production always uses the public site, so a link copied from the desktop app works too.
export function publicUrl(path) {
  const origin = process.env.NODE_ENV === "production" || typeof window === "undefined" ? SUITE_ORIGIN : window.location.origin;
  return `${origin}${BASE}${path}`;
}

export const publicEventUrl = (id) => publicUrl(`/e/${id}`);
export const sharedEventUrl = (token) => publicUrl(`/e/shared/${token}`);
export const publicSeasonUrl = (id) => publicUrl(`/e/season/${id}`);
export const publicEventCalendarUrl = (id) => publicUrl(`/e/${id}/calendar.ics`);
export const publicWallCalendarUrl = (slug) => publicUrl(`/w/${encodeURIComponent(slug)}/calendar.ics`);
