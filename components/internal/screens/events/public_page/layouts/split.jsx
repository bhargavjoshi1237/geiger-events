"use client";

import { Ticket } from "lucide-react";

import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

import { MarkedTitle } from "../event_name";
import { CoverImage } from "../hero";
import { Anchored, EventMetaLine, OVER_COVER, priceLabel } from "./shared";

export function SplitLayout({ ctx }) {
  const {
    event,
    sectionGapStyle,
    themed,
    brandBar,
    blocks,
    sidebarNodes,
    disclaimerSlot,
    meta,
    cta,
    parts,
    coverClass,
    coverStyle,
  } = ctx;

  return (
    <div className="relative z-10 lg:grid lg:min-h-screen lg:grid-cols-2">
      <aside className="relative overflow-hidden lg:sticky lg:top-0 lg:h-screen">
        <div
          className={cn("absolute inset-0", event.coverUrl ? "" : coverClass)}
          style={event.coverUrl ? undefined : coverStyle}
        >
          <CoverImage event={event} />
        </div>
        {event.coverUrl ? (
          <div aria-hidden data-cover-shade className="absolute inset-0 bg-black/60" />
        ) : null}

        <div
          className="relative flex h-full flex-col justify-between gap-10 p-8 lg:p-12"
          style={event.coverUrl ? OVER_COVER : undefined}
        >
          {brandBar}

          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {meta.tags.map((t) => (
                <Badge key={t} data-text="tags" variant="neutral">
                  {t}
                </Badge>
              ))}
            </div>
            <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              <MarkedTitle>{event.name}</MarkedTitle>
            </h1>
            {themed && ctx.theme.tagline ? (
              <p data-text="tagline" className="max-w-md text-base text-text-secondary">
                {ctx.theme.tagline}
              </p>
            ) : null}
            <EventMetaLine event={event} />
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                data-text="buy-button"
                size="lg"
                style={cta.blocked ? undefined : cta.primaryBtnStyle}
                disabled={cta.blocked}
                className={cn(
                  "disabled:opacity-60",
                  cta.blocked || !cta.ctaHover ? "hover:opacity-90" : cta.ctaHover,
                )}
                onClick={() => cta.onCheckout(null)}
              >
                <Ticket className="h-4 w-4" />
                {cta.soldOut ? cta.soldOutAction : cta.buyLabel}
              </Button>
              <span data-text="prices" className="text-sm font-medium text-text-secondary">
                {priceLabel(cta, event)}
              </span>
            </div>
          </div>
        </div>
      </aside>

      <div className="px-6 py-12 sm:px-10 lg:px-12 lg:py-16">
        {disclaimerSlot("top", "mb-8")}
        <div
          className={cn(
            "mx-auto min-w-0 max-w-2xl",
            themed ? "flex flex-col" : "space-y-10",
          )}
          style={sectionGapStyle}
        >
          {disclaimerSlot("hero")}
          {parts.hostsBlock}
          {parts.gallery}
          {blocks.map((b) => (
            <Anchored key={b.id} ctx={ctx} block={b} />
          ))}
          {sidebarNodes.map((b) => b.node)}
          {disclaimerSlot("content")}
        </div>
      </div>
    </div>
  );
}
