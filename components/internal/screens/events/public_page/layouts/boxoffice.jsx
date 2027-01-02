"use client";

import { Check } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { pageText } from "@/lib/events/page_text";
import { readsEnglish } from "@/lib/events/when";
import { cn } from "@/lib/utils";

import { MarkedTitle } from "../event_name";
import { CoverImage } from "../hero";
import { TicketBadge } from "../ticket_badge";
import { Anchored, Shell, EventMetaLine, MetaRows } from "./shared";

function TierCard({ ticket, index, ctx }) {
  const { cta, event } = ctx;
  const t = (text) => pageText(event, text);
  const active = cta.selected === index;
  const free = Number(ticket.price) === 0;
  // The shared flag describes the selected ticket; every other tier answers for itself.
  const soldOut = cta.closed || (active ? cta.soldOut : ticket.soldOut || ticket.offSale);
  const canWait = soldOut && cta.canWaitFor(ticket);
  const blocked = soldOut && !canWait;

  return (
    <div
      data-card
      style={active ? { borderColor: ctx.accent.color } : undefined}
      className={cn(
        "flex flex-col rounded-2xl border p-5",
        active ? "bg-surface-card" : "border-border bg-surface-subtle",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p data-text="tickets" className="min-w-0 text-sm font-semibold text-foreground">{ticket.name}</p>
        <TicketBadge ticket={ticket} />
      </div>
      <p data-text="prices" className="mt-4 text-3xl font-bold tabular-nums text-foreground">
        {free ? t("Free") : cta.money(ticket.price)}
      </p>
      {ticket.note ? (
        <p data-text="tickets-details" className="mt-2 text-sm leading-relaxed text-text-secondary">
          {ticket.note}
        </p>
      ) : null}
      <Button
        data-text="buy-button"
        style={blocked ? undefined : cta.primaryBtnStyle}
        disabled={blocked}
        className={cn(
          "mt-auto w-full disabled:opacity-60",
          blocked || !cta.ctaHover ? "hover:opacity-90" : cta.ctaHover,
        )}
        onClick={() => {
          cta.setSelected(index);
          if (canWait) cta.joinWaitlist(ticket);
          else cta.onCheckout(null);
        }}
      >
        {canWait ? (
          t("Join Waitlist")
        ) : soldOut ? (
          cta.closed ? cta.closedLabel : ticket.offSale ? t(ticket.saleNote) : t("Sold Out")
        ) : cta.rsvp ? (
          cta.buyLabel
        ) : active ? (
          <>
            <Check className="h-4 w-4" /> {free ? t("Register") : "Continue"}
          </>
        ) : (
          <>{free ? t("Register") : "Choose"}</>
        )}
      </Button>
    </div>
  );
}

export function BoxOfficeLayout({ ctx }) {
  const {
    event,
    contentWidth,
    sectionGapStyle,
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

  const t = (text) => pageText(event, text);
  const tiers = cta.tickets || [];
  const cols =
    tiers.length >= 4
      ? "sm:grid-cols-2 lg:grid-cols-4"
      : tiers.length === 3
        ? "sm:grid-cols-3"
        : "sm:grid-cols-2";

  return (
    <div className="relative z-10">
      <Shell width={contentWidth} className="pt-8">
        {disclaimerSlot("top", "mb-8")}
        {brandBar}
      </Shell>

      <Shell width={contentWidth} className="py-10">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
          <div className="space-y-4">
            <p data-text="tags" className="text-xs font-semibold uppercase tracking-[0.25em] text-text-tertiary">
              {meta.tags.join(" · ")}
            </p>
            <h1 className="text-balance text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              <MarkedTitle>{event.name}</MarkedTitle>
            </h1>
            {themed && ctx.theme.tagline ? (
              <p data-text="tagline" className="max-w-xl text-lg text-text-secondary">
                {ctx.theme.tagline}
              </p>
            ) : null}
            <EventMetaLine event={event} />
          </div>
          {event.coverUrl ? (
            <div data-cover-box
              className={cn(
                "aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border",
                coverClass,
              )}
              style={coverStyle}
            >
              <CoverImage event={event} />
            </div>
          ) : null}
        </div>
      </Shell>

      <section className="border-y border-border bg-surface-subtle/40 py-12">
        <Shell width={contentWidth}>
          <h2 className="mb-6 text-lg font-semibold text-foreground">
            {cta.rsvp ? t("RSVP") : cta.soldOut ? t("Tickets") : readsEnglish(event) ? "Choose your ticket" : t("Select ticket")}
          </h2>
          <div className={cn("grid gap-4", cols)}>
            {tiers.map((tier, i) => (
              <TierCard key={tier.id || tier.name} ticket={tier} index={i} ctx={ctx} />
            ))}
          </div>
          {cta.showRemaining && Number.isFinite(cta.remaining) ? (
            <p data-text="tickets-details" className="mt-5 text-center text-sm text-text-secondary">
              {cta.soldOut ? cta.closedLabel : cta.remainingLine}
            </p>
          ) : null}
        </Shell>
      </section>

      <Shell width={contentWidth} className="py-12">
        {disclaimerSlot("hero", "mb-10")}
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14">
          <div
            className={cn("min-w-0", themed ? "flex flex-col" : "space-y-10")}
            style={sectionGapStyle}
          >
            <div className="empty:hidden [&>div]:border-t-0 [&>div]:pt-0">{parts.hostsBlock}</div>
            {parts.gallery}
            {blocks.map((b) => (
              <Anchored key={b.id} ctx={ctx} block={b} />
            ))}
            {disclaimerSlot("content")}
          </div>
          <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            {register}
            {sidebarRest.map((b) => b.node)}
            <MetaRows ctx={ctx} />
          </div>
        </div>
      </Shell>
    </div>
  );
}
