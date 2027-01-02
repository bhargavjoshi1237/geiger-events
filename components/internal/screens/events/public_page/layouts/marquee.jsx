"use client";

import { Ticket } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

import { MarkedTitle } from "../event_name";
import { CoverImage } from "../hero";
import {
  Shell,
  blockAnchor,
  MetaRows,
  PAIR_ITEM,
  PAIR_ROW,
  PAIR_WIDE,
  priceLabel,
} from "./shared";

const WIDE = new Set([
  "schedule",
  "location",
  "guests",
  "sponsors",
  "whosgoing",
  "speakers",
  "ondemand",
  "stays",
  "infographics",
  "columns",
]);

export function MarqueeLayout({ ctx }) {
  const {
    event,
    contentWidth,
    themed,
    brandBar,
    blocks,
    register,
    sidebarRest,
    disclaimerSlot,
    meta,
    cta,
    parts,
    coverClass,
    coverStyle,
  } = ctx;

  const run = Array.from({ length: 8 }, (_, i) => i);

  return (
    <div className="relative z-10 overflow-hidden">
      <Shell width={contentWidth} className="pt-8">
        {disclaimerSlot("top", "mb-8")}
        {brandBar}
      </Shell>

      <div className="border-y border-border py-6">
        <div className="flex w-max animate-[ev-marquee_30s_linear_infinite] items-center gap-8 motion-reduce:animate-none">
          {run.map((i) => (
            <span
              key={i}
              data-text="title"
              className="whitespace-nowrap text-5xl font-bold uppercase leading-none tracking-tighter text-foreground sm:text-7xl"
            >
              <MarkedTitle>{event.name}</MarkedTitle>
              <span className="px-8 text-text-tertiary">✦</span>
            </span>
          ))}
        </div>
        <style>{`@keyframes ev-marquee { to { transform: translateX(-50%); } }`}</style>
      </div>

      <Shell width={contentWidth} className="py-12">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
          <div className="space-y-6">
            <div data-cover-box
              className={cn(
                "relative aspect-[21/9] w-full overflow-hidden",
                event.coverUrl ? "" : coverClass,
              )}
              style={event.coverUrl ? undefined : coverStyle}
            >
              <CoverImage event={event} />
            </div>
            <p data-text="tags" className="text-xs font-semibold uppercase tracking-[0.25em] text-text-tertiary">
              {meta.tags.join(" · ")}
            </p>
            {themed && ctx.theme.tagline ? (
              <p data-text="tagline" className="max-w-2xl text-xl leading-snug text-foreground">
                {ctx.theme.tagline}
              </p>
            ) : null}
            <MetaRows ctx={ctx} className="font-mono" />
            <div className="empty:hidden [&>div]:border-t-0 [&>div]:pt-0">{parts.hostsBlock}</div>
            <div className="flex flex-wrap items-center gap-3">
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

          <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            {register}
            {sidebarRest.map((b) => b.node)}
          </div>
        </div>

        {disclaimerSlot("hero", "pt-10")}
        {parts.gallery ? <div className="pt-10">{parts.gallery}</div> : null}

        <div className={cn(PAIR_ROW, "pt-12")}>
          {blocks.map((b) => (
            <div
              key={b.id}
              id={ctx.anchor(blockAnchor(b))}
              className={cn(
                "scroll-mt-24 empty:hidden",
                WIDE.has(b.type) ? PAIR_WIDE : PAIR_ITEM,
              )}
            >
              {b.node}
            </div>
          ))}
        </div>
        {disclaimerSlot("content", "pt-10")}
      </Shell>
    </div>
  );
}
