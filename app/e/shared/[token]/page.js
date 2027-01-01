import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Link2Off } from "lucide-react";

import { fetchSharedEvent } from "@/lib/events/fetch_shared_event";
import { normalizeEvent } from "@/lib/supabase/events";
import PublishedEventPage from "../../[id]/published_event_page";

export const metadata = {
  title: "Event preview",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// An event's page before it is published, or one version of it, for whoever holds the link. Looked up on every visit, so a stopped link stops at once.
export default async function SharedEventRoute({ params }) {
  await connection();
  const { token } = await params;
  const shared = await fetchSharedEvent(token);
  if (!shared) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-background px-6 text-center text-foreground">
        <Link2Off className="size-7 text-text-secondary" aria-hidden="true" />
        <h1 className="text-lg font-semibold">This link doesn&apos;t work any more</h1>
        <p className="max-w-sm text-sm text-text-secondary">The organizer may have stopped sharing it. Ask them for a new one.</p>
      </div>
    );
  }
  // Once the event is out, its own page is the one to register on.
  if (shared.published && shared.version === null) redirect(`/e/${shared.event.id}`);
  return <PublishedEventPage id={shared.event.id} initialEvent={normalizeEvent(shared.event)} shared />;
}
