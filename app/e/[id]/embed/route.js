import { embedDocument, embedLook } from "@/lib/events/embed";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { normalizeEvent } from "@/lib/supabase/events";

// Any website may show it; it holds one link and no forms.
const CSP = "default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *";

// One event as a small card or button, for a frame on another website.
export async function GET(request, { params }) {
  const { id } = await params;
  const asked = Object.fromEntries(["type", "theme", "lang"].map((key) => [key, new URL(request.url).searchParams.get(key) || ""]));
  const row = await fetchEventRow(id);
  const headers = { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP };
  if (!row) return new Response("<!DOCTYPE html><title>Event not found</title>", { status: 404, headers });
  const event = { ...normalizeEvent(row), locked: row.locked || "" };
  const html = embedDocument(event, { ...embedLook(event, asked), locale: asked.lang, url: `../${id}${/^[a-z]{2}(-[A-Z]{2})?$/.test(asked.lang) ? `?lang=${asked.lang}` : ""}` });
  return new Response(html, { headers: { ...headers, "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=300" } });
}
