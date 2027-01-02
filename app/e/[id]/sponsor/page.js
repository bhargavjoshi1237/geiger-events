import { findEventById } from "@/components/internal/screens/events/sample_data";
import { normalizeEvent } from "@/lib/supabase/events";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { eventMetadata } from "@/lib/events/page_meta";
import SponsorClient from "./sponsor_client";

// The event's sponsorship prospectus, served via ISR like the event page itself.
export const revalidate = 10;

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const row = await fetchEventRow(id);
  return eventMetadata(row && normalizeEvent(row), { path: "/sponsor", label: "Sponsorship" });
}

export default async function SponsorProspectusRoute({ params }) {
  const { id } = await params;
  const row = await fetchEventRow(id);
  return <SponsorClient id={id} initialEvent={(row && normalizeEvent(row)) || findEventById(id) || null} />;
}
