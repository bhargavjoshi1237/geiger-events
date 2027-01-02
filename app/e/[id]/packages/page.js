import { findEventById } from "@/components/internal/screens/events/sample_data";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { eventMetadata } from "@/lib/events/page_meta";
import { normalizeEvent } from "@/lib/supabase/events";
import PackagesClient from "./packages_client";

// Served via ISR like the event page itself.
export const revalidate = 10;

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const row = await fetchEventRow(id);
  return eventMetadata(row && normalizeEvent(row), { path: "/packages", label: "Packages" });
}

export default async function PublishedPackagesPage({ params }) {
  const { id } = await params;
  const row = await fetchEventRow(id);
  return <PackagesClient id={id} initialEvent={(row && normalizeEvent(row)) || findEventById(id) || null} />;
}
