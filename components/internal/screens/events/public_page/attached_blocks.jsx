"use client";

import React, { useEffect, useState } from "react";
import { BedDouble, ExternalLink, Mic, Play, PlayCircle } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@geiger/ui/avatar";
import { Button } from "@geiger/ui/button";
import { pickAttached, speakerCard, stayCard } from "@/lib/events/attached_records";
import { videoEmbed } from "@/lib/events/gallery";
import { eventMoney } from "@/lib/events/money";
import { pageText } from "@/lib/events/page_text";
import { sectionTitle } from "@/lib/events/section_titles";

import { initials } from "../sample_data";

const LINK = "inline-flex items-center gap-1 text-xs font-medium text-text-secondary underline-offset-4 hover:text-foreground hover:underline";

function Heading({ icon: Icon, children }) {
  return (
    <h2 data-section-title className="flex items-center gap-2 text-xl font-semibold text-foreground">
      <Icon className="h-5 w-5 text-text-secondary" />
      {children}
    </h2>
  );
}

// The public page gets these from the server; the editor's preview reads the project's own records.
function useAttached(event, shown, ids, module) {
  const [records, setRecords] = useState(null);
  const preview = !Array.isArray(shown) && Array.isArray(ids) && ids.length > 0;
  useEffect(() => {
    if (!preview) return undefined;
    let alive = true;
    import("@/lib/supabase/conference")
      .then(({ conferenceApi }) => conferenceApi.list(event.projectId, module))
      .then((rows) => alive && setRecords(rows || []))
      .catch((e) => console.error("[event_page.attached]", e));
    return () => {
      alive = false;
    };
  }, [preview, event.projectId, module]);
  return Array.isArray(shown) ? shown : pickAttached(records, ids, module);
}

// The speakers chosen for this event, in the order the organizer put them.
export function useSpeakers(event) {
  return useAttached(event || {}, event?.speakers, event?.speakerIds, "speaker").map(speakerCard).filter((s) => s.name);
}

export function SpeakersBlock({ event }) {
  const speakers = useSpeakers(event);
  if (!speakers.length) return null;
  return (
    <section className="space-y-4">
      <Heading icon={Mic}>{sectionTitle(event, "speakers")}</Heading>
      <div className="grid gap-4 sm:grid-cols-2">
        {speakers.map((s) => (
          <div key={s.id} data-card className="flex min-w-0 items-start gap-4 rounded-xl border border-border bg-surface-subtle p-4">
            <Avatar className="h-14 w-14 shrink-0 border border-border">
              {s.photo ? <AvatarImage src={s.photo} alt="" className="object-cover" /> : null}
              <AvatarFallback className="bg-surface-card text-sm text-muted-foreground">{initials(s.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p data-text="guests" className="text-base font-semibold text-foreground">{s.name}</p>
              {s.line ? <p data-text="guests-details" className="text-sm text-text-secondary">{s.line}</p> : null}
              {s.bio ? (
                <details data-text="guests-details" className="mt-2 text-sm text-muted-foreground">
                  <summary className="line-clamp-2 cursor-pointer [details[open]>&]:hidden">{s.bio}</summary>
                  <p className="whitespace-pre-line leading-relaxed">{s.bio}</p>
                </details>
              ) : null}
              {s.links.length ? (
                <p data-text="guests-details" className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                  {s.links.map(([label, url]) => <a key={label} href={url} target="_blank" rel="noopener noreferrer" className={LINK}>{label}</a>)}
                </p>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// Nothing plays from YouTube or Vimeo until the visitor presses play.
function VideoCard({ item }) {
  const [playing, setPlaying] = useState(false);
  const video = videoEmbed(item.url, { autoplay: true });
  return (
    <div className="min-w-0 space-y-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black">
        {video.kind === "file" ? (
          <video src={video.embedUrl} controls playsInline preload="metadata" className="h-full w-full" />
        ) : playing ? (
          <iframe src={video.embedUrl} title={item.title || video.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen className="h-full w-full border-0" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`Play ${item.title || "video"}`} className="group flex h-full w-full items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {video.thumbUrl ? <img src={video.thumbUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-80" /> : null}
            <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-black/70 text-white transition-transform group-hover:scale-105"><Play className="ml-0.5 h-5 w-5" /></span>
          </button>
        )}
      </div>
      {item.title ? <p data-text="blocks" className="text-sm font-semibold text-foreground">{item.title}</p> : null}
      {item.description ? <p data-text="blocks-details" className="whitespace-pre-line text-sm text-text-secondary">{item.description}</p> : null}
    </div>
  );
}

export function OnDemandBlock({ event }) {
  const videos = (Array.isArray(event.videos) ? event.videos : []).filter((v) => videoEmbed(v?.url));
  if (!videos.length) return null;
  return (
    <section className="space-y-4">
      <Heading icon={PlayCircle}>{sectionTitle(event, "ondemand")}</Heading>
      <div className={videos.length > 1 ? "grid gap-6 sm:grid-cols-2" : ""}>
        {videos.map((v, i) => <VideoCard key={v.id || i} item={v} />)}
      </div>
    </section>
  );
}

export function StaysBlock({ event }) {
  const stays = useAttached(event, event.stays, event.stayIds, "housing").map(stayCard).filter((s) => s.name);
  if (!stays.length) return null;
  const money = eventMoney(event);
  return (
    <section className="space-y-4">
      <Heading icon={BedDouble}>{sectionTitle(event, "stays")}</Heading>
      <div data-card className="divide-y divide-border rounded-xl border border-border bg-surface-subtle">
        {stays.map((s) => (
          <div key={s.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.image ? <img src={s.image} alt="" loading="lazy" className="h-16 w-20 shrink-0 rounded-lg border border-border object-cover" /> : null}
            <div className="min-w-0 flex-1 basis-48">
              <p data-text="rows" className="text-sm font-semibold text-foreground">{s.name}</p>
              {s.line ? <p data-text="rows-details" className="text-sm text-text-secondary">{s.line}</p> : null}
              {s.notes ? <p data-text="rows-details" className="mt-1 whitespace-pre-line text-xs text-text-secondary">{s.notes}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {s.rate ? <p data-text="prices" className="text-sm font-medium tabular-nums text-foreground">{money(s.rate)}{s.nightly ? <span className="font-normal text-text-secondary"> {pageText(event, "a night")}</span> : null}</p> : null}
              {s.full ? (
                <span data-text="rows-details" className="text-sm text-text-secondary">{pageText(event, "Fully booked")}</span>
              ) : s.link ? (
                <Button asChild size="sm" variant="outline"><a href={s.link} target="_blank" rel="noopener noreferrer">{pageText(event, "Book")} <ExternalLink className="h-3.5 w-3.5" /></a></Button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
