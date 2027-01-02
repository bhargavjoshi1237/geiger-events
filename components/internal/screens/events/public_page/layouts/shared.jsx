"use client";

import { useEffect, useState } from "react";
import { Clock, MapPin, Ticket } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";

import { pageText } from "@/lib/events/page_text";
import { getBlockMeta } from "../../page_block_library";
import { VisitorTime, venueLine } from "../hero";
import { sidebarSplitColumns } from "@/lib/events/theme";
import { sectionTitle } from "@/lib/events/section_titles";
import { eventDate, eventTime, joinedFromAfar, whenLine } from "@/lib/events/when";

export function Shell({ width, className, style, children }) {
  return (
    <div
      className={cn("mx-auto w-full px-4 sm:px-6 lg:px-8", className)}
      style={{ maxWidth: width, ...style }}
    >
      {children}
    </div>
  );
}

// Grid props for a ticket/details row: the organiser's width ratio when set, else the layout's own column class.
export function splitGrid(ctx, ticketFirst, fallbackClass) {
  const cols = ctx.themed ? sidebarSplitColumns(ctx.theme, ticketFirst) : null;
  if (!cols) return { className: fallbackClass, style: undefined };
  return {
    className: "lg:[grid-template-columns:var(--ev-split)]",
    style: { "--ev-split": cols },
  };
}

export function priceLabel({ tickets, money }, event) {
  const prices = (tickets || []).map((t) => Number(t.price) || 0);
  if (!prices.length) return "";
  const low = Math.min(...prices);
  if (low === 0) return pageText(event, "Free");
  return prices.length > 1 ? pageText(event, "From {price}", { price: money(low) }) : money(low);
}

// `added` is one on a layout that comes without it, where the page makes room for it.
export function StickyBuyBar({ ctx, added }) {
  const { event, cta } = ctx;
  const { soldOut, blocked, onCheckout, primaryBtnStyle, ctaHover } = cta;

  return (
    <div data-part="buy_bar" data-added-bar={added || undefined} className="pointer-events-none fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4">
      <div className="pointer-events-auto mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-border bg-surface-subtle/90 p-3 shadow-lg backdrop-blur-md">
        <div className="min-w-0 flex-1">
          <p data-text="buy-bar" className="truncate text-sm font-semibold text-foreground">
            {event.name}
          </p>
          <p data-text="buy-bar" className="truncate text-xs text-text-secondary">
            {[eventDate(event), priceLabel(cta, event)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button
          data-text="buy-button"
          style={blocked ? undefined : primaryBtnStyle}
          disabled={blocked}
          className={cn(
            "shrink-0 disabled:opacity-60",
            blocked || !ctaHover ? "hover:opacity-90" : ctaHover,
          )}
          onClick={() => onCheckout(null)}
        >
          <Ticket className="h-4 w-4" />
          {soldOut ? cta.soldOutAction : cta.buyLabel}
        </Button>
      </div>
    </div>
  );
}

export function MetaRows({ ctx, className }) {
  const { event, cta } = ctx;
  const time = eventTime(event, { zone: joinedFromAfar(event) });
  const rows = [
    [pageText(event, "Date"), eventDate(event)],
    [pageText(event, "Time"), time && <>{time}<VisitorTime event={event} className="block text-xs font-normal text-text-secondary" /></>],
    [pageText(event, "Venue"), venueLine(event)],
    [sectionTitle(event, "format"), pageText(event, event.type), "format"],
    [pageText(event, "Tickets"), cta.soldOut ? cta.closedLabel : priceLabel(cta, event)],
  ].filter(([, v]) => v);

  return (
    <dl className={cn("divide-y divide-border border-y border-border", className)}>
      {rows.map(([label, value, part]) => (
        <div
          key={label}
          data-part={part}
          className="flex items-baseline justify-between gap-6 py-3"
        >
          <dt data-text="facts-details" className="text-xs font-medium uppercase tracking-widest text-text-tertiary">
            {label}
          </dt>
          <dd data-text="facts" className="text-right text-sm font-medium text-foreground">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function EventMetaLine({ event, className }) {
  return (
    <div
      data-text="facts"
      className={cn(
        "flex flex-wrap gap-x-6 gap-y-2 text-sm text-text-secondary",
        className,
      )}
    >
      <span className="flex items-center gap-2">
        <Clock className="h-4 w-4" />
        {whenLine(event)}
      </span>
      <VisitorTime event={event} />
      <span className="flex items-center gap-2">
        <MapPin className="h-4 w-4" />
        {venueLine(event)}
      </span>
    </div>
  );
}

export const OVER_COVER = {
  color: "#ffffff",
  "--foreground": "#ffffff",
  "--text-secondary": "rgb(255 255 255 / 0.78)",
  "--text-tertiary": "rgb(255 255 255 / 0.60)",
  "--border": "rgb(255 255 255 / 0.25)",
  "--border-strong": "rgb(255 255 255 / 0.4)",
  "--surface-card": "rgb(255 255 255 / 0.12)",
  "--surface-subtle": "rgb(255 255 255 / 0.08)",
  "--surface-active": "rgb(255 255 255 / 0.16)",
};

export function BlockSlot({
  id,
  className,
  label,
  bodyClassName,
  bodyStyle,
  children,
}) {
  return (
    <div id={id} className={cn("scroll-mt-24 has-[[data-block-body]:empty]:hidden", className)}>
      {label}
      <div
        data-block-body
        className={cn("min-w-0", bodyClassName)}
        style={bodyStyle}
      >
        {children}
      </div>
    </div>
  );
}

export const PAIR_ROW = "flex flex-wrap items-start gap-8";
export const PAIR_ITEM = "min-w-0 grow basis-[calc(50%-1rem)]";
export const PAIR_WIDE = "min-w-0 basis-full";

export function blockLabel(block) {
  return block.navLabel || getBlockMeta(block.type)?.label || block.type;
}

export function blockAnchor(block) {
  return `sec-${block.id}`;
}

const NAV_SKIP = new Set(["divider", "spacer", "text", "richtext", "image"]);

export function navBlocks(blocks) {
  return blocks.filter((b) => !NAV_SKIP.has(b.type));
}

export function useScrollSpy(ids) {
  const [active, setActive] = useState(ids[0] || "");

  useEffect(() => {
    if (!ids.length) return undefined;
    const seen = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => seen.set(e.target.id, e.intersectionRatio));
        const best = ids
          .map((id) => [id, seen.get(id) || 0])
          .reduce((a, b) => (b[1] > a[1] ? b : a), [ids[0], 0]);
        if (best[1] > 0) setActive(best[0]);
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: [0, 0.25, 0.5, 1] },
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [ids.join("|")]);

  return active;
}

// One page section that links can jump to; it takes no room when its block has nothing to show.
export function Anchored({ ctx, block }) {
  return (
    <section id={ctx.anchor(blockAnchor(block))} className="min-w-0 scroll-mt-24 empty:hidden">
      {block.node}
    </section>
  );
}
