"use client";

import { callJson } from "@/lib/messaging/post_json";

const COOKIE_PREFIX = "geiger_aff_";
const cookieName = (eventId) => `${COOKIE_PREFIX}${String(eventId).replace(/[^a-zA-Z0-9-]/g, "")}`;

function storeRef(eventId, ref, days) {
  document.cookie = `${cookieName(eventId)}=${encodeURIComponent(ref)}; path=/; max-age=${Math.max(1, Number(days) || 30) * 86400}; SameSite=Lax`;
}

// The affiliate link this visitor last came from, sent along with their order.
export function readRef(eventId) {
  if (typeof document === "undefined" || !eventId) return null;
  const name = `${cookieName(eventId)}=`;
  const hit = document.cookie.split("; ").find((part) => part.startsWith(name));
  return hit ? decodeURIComponent(hit.slice(name.length)) : null;
}

// Remembers a visit on a tracked link (?ref=…) for as long as the program says, and takes the ref out of the address bar.
export async function captureRefFromUrl(eventId) {
  if (typeof window === "undefined" || !eventId) return false;
  const params = new URLSearchParams(window.location.search);
  const ref = params.get("ref");
  if (!ref) return false;
  const visit = { ref, url: window.location.href, referrer: document.referrer };
  params.delete("ref");
  const query = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  const result = await callJson(`/e/${encodeURIComponent(eventId)}/ref`, { body: visit });
  if (!result.ok) return false;
  storeRef(eventId, ref, result.days);
  return true;
}
