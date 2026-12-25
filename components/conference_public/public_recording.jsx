"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import { Clock, Mic, PlayCircle, Share2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { RoomPlayer } from "./room_player";

// A recording the organizer shared with everyone who has the link.
export function PublicRecording({ recording: cfg }) {
  const share = () => {
    const url = window.location.href;
    if (navigator.share) return navigator.share({ title: cfg.name, url }).catch(() => {});
    return navigator.clipboard?.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy the link."));
  };
  const { tags } = cfg;

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-background/80 px-4 py-3 backdrop-blur sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center">
            <Image
              src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/logo1.svg`}
              alt="Logo"
              width={20}
              height={20}
              className="geiger-logo"
            />
          </div>
          <span className="truncate text-sm font-semibold text-foreground">
            Geiger Studios
          </span>
        </Link>
        <Button
          variant="outline"
          size="sm"
          onClick={share}
          className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
        >
          <Share2 className="h-4 w-4" /> Share
        </Button>
      </header>

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-5 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-text-tertiary">
          <PlayCircle className="h-4 w-4" /> Recording
        </div>

        <RoomPlayer player={cfg.player} title={cfg.name} captionsPath={`/r/${cfg.id}/captions`} />

        <div className="mt-6 space-y-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {cfg.name}
            </h1>
            {cfg.session || cfg.speaker || cfg.duration || cfg.recordedAt ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
                {cfg.session ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Mic className="h-4 w-4" /> {cfg.session}
                  </span>
                ) : null}
                {cfg.speaker ? <span>with {cfg.speaker}</span> : null}
                {cfg.duration ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4" /> {cfg.duration}
                  </span>
                ) : null}
                {cfg.recordedAt ? <span>{cfg.recordedAt}</span> : null}
              </div>
            ) : null}
          </div>

          {cfg.description ? (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {cfg.description}
            </p>
          ) : null}

          {tags.length ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {tags.map((t) => (
                <span
                  key={t}
                  className="rounded-md border border-border bg-surface-card px-2 py-1 text-xs text-text-secondary"
                >
                  {t}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
