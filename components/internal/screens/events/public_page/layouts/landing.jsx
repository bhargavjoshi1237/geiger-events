"use client";

import { Ticket } from "lucide-react";

import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

import { MarkedTitle } from "../event_name";
import { CoverImage } from "../hero";
import {
  Shell,
  blockAnchor,
  BlockSlot,
  EventMetaLine,
  OVER_COVER,
  priceLabel,
} from "./shared";

function CtaBand({ ctx, tone = "accent" }) {
  const { cta, event } = ctx;
  return (
    <section
      className={cn(
        "border-y border-border py-14",
        tone === "accent" ? "bg-surface-subtle" : "",
      )}
    >
      <Shell width={ctx.contentWidth} className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {cta.soldOut ? (cta.closedLabel === "Sold out" ? "This event is sold out" : cta.closedLabel) : `Secure your place at ${event.name}`}
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-text-secondary">
          {cta.soldOut
            ? event.status === "Draft"
              ? "Tickets will be available here once sales open."
              : cta.blocked
                ? "Registration has closed for this event."
                : "Join the waitlist and we'll email you if a place opens up."
            : `${priceLabel(cta)} · ${cta.showRemaining && Number.isFinite(cta.remaining) ? `${cta.remaining.toLocaleString("en-US")} tickets remaining` : "Book before it fills up"}`}
        </p>
        <Button
          data-text="buy-button"
          size="lg"
          style={cta.blocked ? undefined : cta.primaryBtnStyle}
          disabled={cta.blocked}
          className={cn(
            "mt-6 disabled:opacity-60",
            cta.blocked || !cta.ctaHover ? "hover:opacity-90" : cta.ctaHover,
          )}
          onClick={() => cta.onCheckout(null)}
        >
          <Ticket className="h-4 w-4" />
          {cta.soldOut ? cta.soldOutAction : cta.buyLabel}
        </Button>
      </Shell>
    </section>
  );
}

export function LandingLayout({ ctx }) {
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

  const midpoint = blocks.length >= 4 ? Math.ceil(blocks.length / 2) : -1;

  const band = (b, i) => (
    <BlockSlot
      key={b.id}
      id={ctx.anchor(blockAnchor(b))}
      className={cn(
        "py-16",
        i % 2 === 1 ? "border-y border-border bg-surface-subtle/50" : "",
      )}
      bodyClassName="mx-auto w-full px-4 sm:px-6 lg:px-8"
      bodyStyle={{ maxWidth: contentWidth }}
    >
      {b.node}
    </BlockSlot>
  );

  return (
    <div className="relative z-10">
      <Shell width={contentWidth} className="pt-8">
        {disclaimerSlot("top", "mb-8")}
        {brandBar}
      </Shell>

      <section className="relative overflow-hidden py-20 sm:py-28">
        <div
          className={cn("absolute inset-0", event.coverUrl ? "" : coverClass)}
          style={event.coverUrl ? undefined : coverStyle}
        >
          <CoverImage event={event} />
        </div>
        {event.coverUrl ? (
          <div aria-hidden data-cover-shade className="absolute inset-0 bg-black/60" />
        ) : null}
        <Shell
          width={contentWidth}
          className="relative"
          style={event.coverUrl ? OVER_COVER : undefined}
        >
          <div className="max-w-2xl space-y-5">
            <div className="flex flex-wrap gap-2">
              {meta.tags.map((t) => (
                <Badge key={t} data-text="tags" variant="neutral">
                  {t}
                </Badge>
              ))}
            </div>
            <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-6xl">
              <MarkedTitle>{event.name}</MarkedTitle>
            </h1>
            {themed && ctx.theme.tagline ? (
              <p data-text="tagline" className="max-w-xl text-lg text-text-secondary">
                {ctx.theme.tagline}
              </p>
            ) : null}
            <EventMetaLine event={event} />
            <div className="flex flex-wrap items-center gap-3 pt-2">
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
                {priceLabel(cta)}
              </span>
            </div>
          </div>
        </Shell>
      </section>

      {disclaimerSlot("hero", "py-8")}

      <section className="py-12">
        <Shell width={contentWidth} className="space-y-8">
          {parts.hostsBlock}
          {parts.gallery}
        </Shell>
      </section>

      {blocks.map((b, i) => (
        <div key={b.id}>
          {i === midpoint ? <CtaBand ctx={ctx} /> : null}
          {band(b, i)}
        </div>
      ))}

      <section className="border-t border-border py-16">
        <Shell width={contentWidth}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr] lg:gap-12">
            <div>{register}</div>
            <div className="space-y-4">{sidebarRest.map((b) => b.node)}</div>
          </div>
        </Shell>
      </section>

      <CtaBand ctx={ctx} tone="plain" />
      {disclaimerSlot("content", "py-8")}
    </div>
  );
}
