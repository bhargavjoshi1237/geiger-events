import { CalendarClock } from "lucide-react";
import { Logo } from "@geiger/ui";

import { CoverPicture, PublicEventCard } from "@/components/guest_pages/event_card";
import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { FollowButton } from "@/components/internal/screens/discovery/public_follow";
import { fetchSeries } from "@/lib/events/fetch_series";
import { isVideoFileUrl } from "@/lib/events/gallery";
import { publicSeriesUrl } from "@/lib/events/series_url";
import { eventOfRow, whenLine } from "@/lib/events/when";

// Cached like the event pages, so switching the page on or off shows within seconds.
export const revalidate = 10;

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }) {
  const { seriesId } = await params;
  const series = await fetchSeries(seriesId);
  if (!series?.id) return { title: "Event series · Geiger Events", robots: { index: false, follow: false } };
  const title = [series.name || "Event series", series.organizer].filter(Boolean).join(" · ");
  const description = String(series.description || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const url = publicSeriesUrl(series.id);
  const images = /^https:\/\//i.test(series.cover_url) && !isVideoFileUrl(series.cover_url) ? [series.cover_url] : [];
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: series.listed, follow: series.listed },
    openGraph: { type: "website", title, description, url, images },
    twitter: { card: images.length ? "summary_large_image" : "summary", title, description, images },
  };
}

// An event series people can follow: what it is, and its coming public events.
export default async function SeriesPage({ params }) {
  const { seriesId } = await params;
  const series = await fetchSeries(seriesId);
  if (!series?.id) {
    return (
      <GuestShell>
        <GuestNotice title={series?.failed ? "Couldn't load this series" : "We couldn't find this series"}>
          {series?.failed ? "Try again in a moment." : "The link may be incomplete, or the organizer has closed this page."}
        </GuestNotice>
      </GuestShell>
    );
  }
  const { events } = series;
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background px-4 py-10 text-foreground">
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-10">
        <section className="flex flex-col-reverse gap-6 md:flex-row md:items-center md:justify-between md:gap-10">
          <div className="min-w-0 flex-1 space-y-4">
            <div className="space-y-1.5">
              {series.organizer ? <p className="text-sm font-medium text-text-secondary">{series.organizer}</p> : null}
              <h1 className="text-balance break-words text-3xl font-semibold tracking-tight sm:text-4xl">{series.name}</h1>
            </div>
            {series.description ? <p className="max-w-2xl whitespace-pre-line text-base leading-relaxed text-muted-foreground">{series.description}</p> : null}
            <div className="flex flex-wrap items-center gap-3">
              <FollowButton projectId={series.project_id} organiserName={series.organizer || series.name} />
              <p className="text-sm text-text-secondary">Get an email when new events are announced.</p>
            </div>
          </div>
          {series.cover_url ? <CoverPicture url={series.cover_url} className="aspect-video w-full rounded-xl border border-border md:w-96" /> : null}
        </section>
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Upcoming events</h2>
          {events.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {events.map((event) => (
                <PublicEventCard key={event.id} event={event} when={whenLine(eventOfRow(event))}>
                  {event.status === "Sold out" ? "Sold out" : null}
                </PublicEventCard>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <CalendarClock className="h-6 w-6 text-text-tertiary" />
              <p className="font-medium">No dates yet</p>
              <p className="text-sm text-text-secondary">Follow to hear when the next one is announced.</p>
            </div>
          )}
        </section>
      </main>
      <footer className="mx-auto mt-10 flex items-center gap-2 text-xs text-text-tertiary"><Logo size={14} /> Geiger Events</footer>
    </div>
  );
}
