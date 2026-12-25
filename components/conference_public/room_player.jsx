"use client";

import React from "react";
import { ExternalLink, VideoOff } from "lucide-react";

import { Button } from "@geiger/ui";
import { languageName } from "@/lib/live/captions";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

// A video, an embedded player, or the button that opens Zoom, Meet or Teams.
export function RoomPlayer({ player, title, captionsPath = "" }) {
  if (player.type === "none") {
    return <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle text-text-secondary"><VideoOff className="h-8 w-8" /><p className="text-sm">The organizer hasn&apos;t added a link yet.</p></div>;
  }
  if (player.type === "link") {
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border border-border bg-surface-subtle px-4 py-12 text-center">
        <p className="max-w-prose text-sm text-text-secondary">This opens in a new tab.</p>
        <Button asChild className="h-11"><a href={player.src} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> {player.label}</a></Button>
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-black">
      {player.type === "iframe" ? (
        <iframe src={player.src} title={title} className="aspect-video w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      ) : (
        <video src={player.src} controls playsInline autoPlay={player.startAt > 0} className="aspect-video w-full bg-black" onLoadedMetadata={(e) => { if (player.startAt) e.currentTarget.currentTime = player.startAt; }}>
          {(player.tracks || []).map((t, i) => <track key={t.id} kind="captions" src={`${BASE}${captionsPath}?id=${t.id}`} srcLang={t.language || "en"} label={t.language ? languageName(t.language) : "Captions"} default={i === 0} />)}
        </video>
      )}
    </div>
  );
}
