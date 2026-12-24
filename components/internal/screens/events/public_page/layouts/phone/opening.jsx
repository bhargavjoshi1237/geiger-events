"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Menu, Moon, Share2, Sun, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { linkProps } from "@/lib/events/ctas";
import { pageText } from "@/lib/events/page_text";
import { whenOf } from "@/lib/events/when";
import { splitTitle, titleFontSize } from "@/lib/events/phone_layout";
import { FollowButton } from "@/components/internal/screens/discovery/public_follow";

import { CoverImage, WhenNotes } from "../../hero";
import { priceLabel, useScrollSpy } from "../shared";
import { STRIP } from "./kit";

const ICON_BUTTON = "flex size-11 items-center justify-center";
const MENU_ROW = "flex min-h-12 w-full items-center gap-3 px-5 text-left text-base font-semibold text-foreground";
const STUCK = "sticky top-[calc(var(--ev-chrome-h,0px)+var(--sp-bar,0px))] z-30 bg-background";

// Logo, share and menu. `over` lays it on the cover, `pinned` keeps it on screen with the event's name in it.
export function TopBar({ ctx, over, pinned }) {
  const { event, header, modeSwitch, meta } = ctx;
  const [open, setOpen] = useState(false);
  if (ctx.pinnedBar && !pinned) return null;

  const cta = header.cfg?.cta;
  const links = [
    ...(header.cfg?.links || []),
    // The dock already carries the way to tickets.
    ...(cta && cta.url !== "#tickets" ? [cta] : []),
  ].filter((l) => l.url);
  const host = meta.hosts[0];
  const logo = header.logo?.url || host?.avatarUrl;
  const light = modeSwitch?.mode === "light";
  const onCover = over && event.coverUrl;

  return (
    <div
      className={cn(
        over && "absolute inset-x-0 top-0 z-40",
        pinned && "sticky top-[var(--ev-chrome-h,0px)] z-40 border-b border-border bg-background",
      )}
    >
      {onCover ? (
        <div aria-hidden className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/50 to-transparent" />
      ) : null}
      <div
        className={cn(
          "relative flex items-center gap-3 pl-5 pr-2",
          pinned ? "h-14" : "h-16",
          onCover ? "text-white" : "text-foreground",
        )}
      >
        <span className="mr-auto flex min-w-0 items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logo}
              alt={host?.name || ""}
              className={cn("w-auto shrink-0 object-contain object-left", pinned ? "h-6 max-w-20" : "h-7 max-w-[140px]")}
            />
          ) : null}
          {pinned || !logo ? (
            <span className="block truncate text-base font-semibold">{pinned ? event.name : host?.name}</span>
          ) : null}
        </span>
        <span className="flex shrink-0">
          {header.onShare ? (
            <button type="button" aria-label="Share this event" onClick={header.onShare} className={ICON_BUTTON}>
              <Share2 className="size-5" />
            </button>
          ) : null}
          {links.length || modeSwitch ? (
            <button
              type="button"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className={ICON_BUTTON}
            >
              {open ? <X className="size-[22px]" /> : <Menu className="size-[22px]" />}
            </button>
          ) : null}
        </span>
      </div>
      {open ? (
        <nav aria-label="Menu" className="relative border-y border-border bg-surface-subtle py-2">
          {links.map((l) => (
            <a key={`${l.label}-${l.url}`} {...linkProps(l.url)} onClick={() => setOpen(false)} className={MENU_ROW}>
              {l.label}
            </a>
          ))}
          {modeSwitch ? (
            <button type="button" onClick={modeSwitch.toggle} className={MENU_ROW}>
              {light ? <Moon className="size-5" /> : <Sun className="size-5" />}
              {light ? "Dark mode" : "Light mode"}
            </button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

export function Cover({ ctx, className }) {
  const { event, coverClass, coverStyle } = ctx;
  return (
    <div
      className={cn("overflow-hidden", className, event.coverUrl ? "" : coverClass)}
      style={event.coverUrl ? undefined : coverStyle}
    >
      <CoverImage event={event} />
    </div>
  );
}

// With a `cap` the name runs as ordinary text up to that size; without one it is split into lines set as large as they fit.
export function Title({ ctx, cap, inset, className }) {
  const { event, theme } = ctx;
  if (cap) {
    return (
      <h1
        className={cn("text-balance break-words leading-[1.08] text-foreground", className)}
        style={{ fontSize: titleFontSize(String(event.name || "").split(/\s+/), theme, { cap, inset }) }}
      >
        {event.name}
      </h1>
    );
  }
  const { kicker, lines } = splitTitle(event.name);
  return (
    <h1 className={cn("break-words text-foreground", className)}>
      {kicker ? <span className="block pb-1 text-[28px] leading-tight">{kicker}</span> : null}
      <span className="block leading-[1.02]" style={{ fontSize: titleFontSize(lines, theme, { inset }) }}>
        {lines.map((l) => (
          <span key={l} className="block">
            {l}
          </span>
        ))}
      </span>
    </h1>
  );
}

export function factsOf(event) {
  const place = event.city === "Remote" ? "Online" : event.city || event.address || "";
  const when = whenOf(event);
  const venue = [event.venue, event.location?.room].filter(Boolean).join(", ") || place || pageText(event, "Venue to be announced");
  return {
    date: [when.weekday, when.date].filter(Boolean).join(", ") || pageText(event, "Date to be announced"),
    time: when.range ? <>{when.range}<WhenNotes event={event} className="block text-sm font-normal" /></> : "",
    venue,
    place: place === venue ? "" : place,
  };
}

function Fact({ top, bottom }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold text-foreground">{top}</p>
      <p className="text-text-secondary">{bottom}</p>
    </div>
  );
}

// When on the left, where on the right.
export function Facts({ event, className }) {
  const f = factsOf(event);
  return (
    <div className={cn("grid grid-cols-2 gap-4 text-base leading-[22px]", className)}>
      <Fact top={f.date} bottom={f.time} />
      <Fact top={f.venue} bottom={f.place} />
    </div>
  );
}

// The same facts as a table, one line each.
export function FactRows({ ctx, className }) {
  const { event, cta } = ctx;
  const f = factsOf(event);
  const rows = [
    ["Date", f.date],
    ["Time", f.time],
    ["Venue", f.venue],
    ["City", f.place],
    ["Tickets", cta.soldOut ? pageText(event, cta.closedLabel) : priceLabel(cta, event)],
  ].filter(([, value]) => value);
  return (
    <dl className={cn("text-base leading-[22px]", className)}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-6 border-t border-border py-3">
          <dt className="shrink-0 text-text-secondary">{pageText(event, label)}</dt>
          <dd className="min-w-0 text-right font-semibold tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Notice({ text }) {
  const [open, setOpen] = useState(false);
  const cut = text.indexOf(". ") + 1;
  const short = cut > 20 && cut < 160 && text.length > cut + 60;
  return (
    <p className="whitespace-pre-line text-sm leading-[21px] text-text-secondary">
      {short && !open ? text.slice(0, cut) : text}
      {short && !open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ml-1 py-2 text-foreground underline underline-offset-[3px]"
        >
          Read the notice
        </button>
      ) : null}
    </p>
  );
}

// The organiser's line, who is hosting, and any notice. Leave a part out to skip it.
export function Intro({ ctx, tagline, host: showHost, notice }) {
  const { event, meta } = ctx;
  const [host, ...others] = showHost ? meta.hosts : [];
  if (!tagline && !host && !notice) return null;
  return (
    <section className="space-y-6 px-5 pt-8">
      {tagline ? <p className="text-[19px] leading-[29px] text-foreground">{tagline}</p> : null}
      {host ? (
        <div className="flex items-center justify-between gap-4">
          <p className="min-w-0 text-base text-text-secondary">
            Hosted by <span className="font-semibold text-foreground">{host.name}</span>
            {others.length ? ` with ${others.map((h) => h.name).join(", ")}` : ""}
          </p>
          {event.projectId ? (
            <FollowButton
              projectId={event.projectId}
              organiserName={host.name}
              subtle
              className="h-11 shrink-0 px-4 text-[15px] text-foreground"
            />
          ) : null}
        </div>
      ) : null}
      {notice ? <Notice text={notice} /> : null}
    </section>
  );
}

// Section links that stay under the thumb while scrolling, following the section on screen.
export function SectionNav({ items }) {
  const active = useScrollSpy(items.map((i) => i.id));
  const strip = useRef(null);

  useEffect(() => {
    const el = strip.current;
    const link = el?.querySelector("[aria-current]");
    if (link) el.scrollTo({ left: link.offsetLeft - 20, behavior: "smooth" });
  }, [active]);

  if (items.length < 2) return null;
  return (
    <nav
      ref={strip}
      aria-label="Sections"
      className={cn(STRIP, STUCK, "mt-7 snap-none gap-6 border-b border-border px-5")}
    >
      {items.map((i) => (
        <a
          key={i.id}
          href={`#${i.id}`}
          aria-current={i.id === active ? "true" : undefined}
          className={cn(
            "flex h-[51px] shrink-0 items-center border-b-2 text-[15px] font-semibold transition-colors",
            i.id === active ? "border-foreground text-foreground" : "border-transparent text-text-secondary",
          )}
        >
          {i.label}
        </a>
      ))}
    </nav>
  );
}

// The section on screen and how far along it is; a tap opens the full list.
export function SectionPicker({ items }) {
  const active = useScrollSpy(items.map((i) => i.id));
  const [open, setOpen] = useState(false);

  if (items.length < 2) return null;
  const at = Math.max(0, items.findIndex((i) => i.id === active));
  return (
    <nav aria-label="Sections" className={cn(STUCK, "mt-7 border-y border-border")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-[52px] w-full items-center gap-3 px-5 text-left"
      >
        <span className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">{items[at].label}</span>
        <span className="shrink-0 text-[15px] tabular-nums text-text-secondary">
          {at + 1} of {items.length}
        </span>
        <ChevronDown aria-hidden className={cn("size-5 shrink-0 text-text-secondary transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <ol className="absolute inset-x-0 top-full max-h-[60svh] overflow-y-auto border-b border-border bg-background pb-2">
          {items.map((i) => (
            <li key={i.id}>
              <a
                href={`#${i.id}`}
                aria-current={i.id === active ? "true" : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex min-h-12 items-center border-t border-border px-5 text-base",
                  i.id === active ? "font-semibold text-foreground" : "text-text-secondary",
                )}
              >
                {i.label}
              </a>
            </li>
          ))}
        </ol>
      ) : null}
    </nav>
  );
}
