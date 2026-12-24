import { connection } from "next/server";
import { CalendarSearch, ChevronLeft, ChevronRight } from "lucide-react";
import { Logo } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";

import { eventWhen } from "@/lib/guest_emails/copy";
import { adminClient } from "@/lib/supabase/admin";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const PAGE = 24;
export const metadata = { title: "Find an event", description: "Upcoming public events from organizers on Geiger Events." };

const text = (v) => String(Array.isArray(v) ? v[0] : v || "").trim().slice(0, 80);
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(text(v)) ? text(v) : "");

async function find({ q, city, from, page }) {
  const sb = adminClient();
  if (!sb) return null;
  const { data, error } = await sb.rpc("directory_events", { p_search: q, p_city: city, p_from: from || null, p_limit: PAGE, p_offset: page * PAGE });
  if (error) console.error("[discover]", error.message);
  return error ? null : data || [];
}

function EventCard({ event }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface-subtle transition-colors hover:border-border-strong">
      <a href={`${BASE}/e/${event.id}`} className="flex flex-1 flex-col">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {/^https:\/\//i.test(event.cover_url || "") ? <img src={event.cover_url} alt="" loading="lazy" className="aspect-video w-full object-cover" /> : <div className="aspect-video w-full bg-surface-strong" />}
        <div className="flex flex-1 flex-col gap-1 p-4">
          <h2 className="line-clamp-2 font-medium text-foreground">{event.name}</h2>
          <p className="text-sm text-text-secondary">{eventWhen(event)}</p>
          <p className="truncate text-sm text-text-secondary">{event.type === "Online" ? "Online" : [event.venue, event.city].filter(Boolean).join(", ")}</p>
        </div>
      </a>
      {event.organizer ? <p className="border-t border-border px-4 py-3 text-xs text-text-tertiary">{event.wall_slug ? <a className="hover:text-foreground hover:underline" href={`${BASE}/w/${encodeURIComponent(event.wall_slug)}`}>{event.organizer}</a> : event.organizer}</p> : null}
    </article>
  );
}

// Upcoming events of the organizers who chose to be listed.
export default async function DiscoverPage({ searchParams }) {
  await connection();
  const params = await searchParams;
  const query = { q: text(params.q), city: text(params.city), from: day(params.from), page: Math.min(200, Math.max(0, Math.floor(Number(params.page)) || 0)) };
  const events = await find(query);
  const total = Number(events?.[0]?.total || 0);
  const link = (page) => `?${new URLSearchParams(Object.entries({ ...query, page: page || "" }).filter(([, v]) => v))}`;
  const filtered = query.q || query.city || query.from;
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background px-4 py-10 text-foreground">
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Find an event</h1>
        <form className="grid gap-2 sm:grid-cols-[1fr_12rem_11rem_auto]" role="search">
          <Input name="q" type="search" aria-label="Event or organizer" placeholder="Event or organizer" defaultValue={query.q} maxLength={80} />
          <Input name="city" aria-label="Place" placeholder="City or venue" defaultValue={query.city} maxLength={80} />
          <Input name="from" type="date" aria-label="From" defaultValue={query.from} />
          <Button type="submit">Search</Button>
        </form>
        {events?.length ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{events.map((event) => <EventCard key={event.id} event={event} />)}</div>
            {total > PAGE ? (
              <nav aria-label="Pages" className="flex items-center justify-between text-sm text-text-secondary">
                {query.page ? <a className="flex items-center gap-1 hover:text-foreground" href={link(query.page - 1)}><ChevronLeft className="h-4 w-4" /> Previous</a> : <span />}
                {(query.page + 1) * PAGE < total ? <a className="flex items-center gap-1 hover:text-foreground" href={link(query.page + 1)}>Next <ChevronRight className="h-4 w-4" /></a> : <span />}
              </nav>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-center">
            <CalendarSearch className="h-6 w-6 text-text-tertiary" />
            <p className="font-medium">{!events ? "Events can't be loaded right now" : filtered ? "Nothing matches" : "No events listed yet"}</p>
            <p className="text-sm text-text-secondary">{!events ? "Please try again in a moment." : filtered ? <a className="underline underline-offset-4" href="?">Show every event</a> : "Organizers choose to be listed here. Check back soon."}</p>
          </div>
        )}
      </main>
      <footer className="mx-auto mt-10 flex items-center gap-2 text-xs text-text-tertiary"><Logo size={14} /> Geiger Events</footer>
    </div>
  );
}
