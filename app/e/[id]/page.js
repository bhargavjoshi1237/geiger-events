import { findEventById } from "@/components/internal/screens/events/sample_data";
import { normalizeEvent } from "@/lib/supabase/events";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { eventMetadata, eventStructuredData } from "@/lib/events/page_meta";
import PublishedEventPage from "./published_event_page";

// ISR: each event page renders on its first visit and is then served from the CDN, refreshed in the background on the same window as the event read.
export const revalidate = 10;

export async function generateStaticParams() {
  return [];
}

// The same read as the page's, so Next answers both from one request.
async function loadEvent(id) {
  const row = await fetchEventRow(id);
  return { row, event: (row && normalizeEvent(row)) || findEventById(id) };
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const { row } = await loadEvent(id);
  return eventMetadata(row && normalizeEvent(row));
}

export default async function PublishedEventRoute({ params }) {
  const { id } = await params;
  const { row, event } = await loadEvent(id);
  const data = row ? eventStructuredData(event, row) : null;
  return (
    <>
      {data ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} /> : null}
      <PublishedEventPage id={id} initialEvent={event} />
    </>
  );
}
