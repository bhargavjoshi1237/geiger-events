import { normalizeEvent } from "@/lib/supabase/events";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { WaitlistPage } from "@/components/internal/screens/events/waitlist_page/waitlist_page";

export const metadata = { title: "Your place on the waitlist", robots: { index: false, follow: false }, referrer: "no-referrer" };

// A guest's own place in line. The token in the address is the only key to it.
export default async function WaitlistRoute({ params, searchParams }) {
  const { id } = await params;
  const { t: token = "" } = await searchParams;
  const row = await fetchEventRow(id);
  return <WaitlistPage eventId={id} token={String(token)} event={row && !row.locked ? normalizeEvent(row) : null} />;
}
