"use client";

import { useEffect, useRef, useState } from "react";
import { Menu, Moon, Share2, Sun, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { linkProps } from "@/lib/events/ctas";
import { eventTimezoneLabel, eventWeekday } from "@/lib/events/schedule";
import { splitTitle, titleFontSize } from "@/lib/events/phone_layout";
import { FollowButton } from "@/components/internal/screens/discovery/public_follow";

import { formatDate } from "../../../sample_data";
import { CoverImage } from "../../hero";
import { useScrollSpy } from "../shared";
import { STRIP } from "./kit";

const ICON_BUTTON = "flex size-11 items-center justify-center";
const MENU_ROW = "flex min-h-12 w-full items-center gap-3 px-5 text-left text-base font-semibold text-foreground";

function TopBar({ ctx }) {
  const { event, header, modeSwitch, meta } = ctx;
  const [open, setOpen] = useState(false);
  const cta = header.cfg?.cta;
  const links = [
    ...(header.cfg?.links || []),
    // The dock already carries the way to tickets.
    ...(cta && cta.url !== "#tickets" ? [cta] : []),
  ].filter((l) => l.url);
  const host = meta.hosts[0];
  const logo = header.logo?.url || host?.avatarUrl;
  const light = modeSwitch?.mode === "light";

  return (
    <div className="absolute inset-x-0 top-0 z-20">
      {event.coverUrl ? (
        <div aria-hidden className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/50 to-transparent" />
      ) : null}
      <div className={cn("relative flex h-16 items-center pl-5 pr-2", event.coverUrl ? "text-white" : "text-foreground")}>
        <span className="mr-auto min-w-0">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={host?.name || ""} className="h-7 w-auto max-w-[140px] object-contain object-left" />
          ) : (
            <span className="block truncate text-base font-semibold">{host?.name}</span>
          )}
        </span>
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

function Fact({ top, bottom }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold text-foreground">{top}</p>
      <p className="text-text-secondary">{bottom}</p>
    </div>
  );
}

// The cover stands undimmed in the top of the screen and fades into the page, so the title never sits on a face.
export function Opening({ ctx }) {
  const { event, theme, coverClass, coverStyle } = ctx;
  const { kicker, lines } = splitTitle(event.name);
  const time = [event.time, eventTimezoneLabel(event)].filter(Boolean).join(" ");
  const place = event.city === "Remote" ? "Online" : event.city || event.address;

  return (
    <section
      id="sec-top"
      className="relative flex h-[calc(100svh-76px)] max-h-[780px] min-h-[600px] flex-col justify-end"
    >
      <div
        className={cn(
          "absolute inset-x-0 top-0 h-[71%] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_70%,transparent)] [&_img]:object-top [&_video]:object-top",
          event.coverUrl ? "" : coverClass,
        )}
        style={event.coverUrl ? undefined : coverStyle}
      >
        <CoverImage event={event} />
      </div>
      <TopBar ctx={ctx} />
      <div className="relative space-y-5 px-5 pb-6">
        <h1 className="break-words text-foreground">
          {kicker ? <span className="block pb-1 text-[28px] leading-tight">{kicker}</span> : null}
          <span className="block leading-[1.02]" style={{ fontSize: titleFontSize(lines, theme) }}>
            {lines.map((l) => (
              <span key={l} className="block">
                {l}
              </span>
            ))}
          </span>
        </h1>
        <div className="grid grid-cols-2 gap-4 text-base leading-[22px]">
          <Fact top={[eventWeekday(event), formatDate(event.date)].filter(Boolean).join(", ")} bottom={time} />
          <Fact top={event.venue} bottom={place === event.venue ? "" : place} />
        </div>
      </div>
    </section>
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

export function Intro({ ctx, notice }) {
  const { event, theme, meta } = ctx;
  const [host, ...others] = meta.hosts;
  return (
    <section className="space-y-6 px-5 pt-8">
      {theme.tagline ? <p className="text-[19px] leading-[29px] text-foreground">{theme.tagline}</p> : null}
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
      className={cn(STRIP, "sticky top-[var(--ev-chrome-h,0px)] z-30 mt-7 snap-none gap-6 border-b border-border bg-background px-5")}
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
