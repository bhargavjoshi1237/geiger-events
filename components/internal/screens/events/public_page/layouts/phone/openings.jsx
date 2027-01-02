"use client";

import { useEffect, useRef } from "react";
import { MapPin } from "lucide-react";

import { cn } from "@/lib/utils";
import { entryUrl, fitClass, galleryItem } from "@/lib/events/gallery";
import { phoneTitle, posterLines, titleFontSize } from "@/lib/events/phone_layout";
import { bandTokens } from "@/lib/events/theme";

import { MONTHS } from "../../constants";
import { blockAnchor, OVER_COVER } from "../shared";
import { MarkedLines, MarkedTitle } from "../../event_name";
import { VisitorTime } from "../../hero";
import { STRIP } from "./kit";
import { Cover, FactRows, Facts, Title, TopBar, factsOf, openingHeight, shapeOf } from "./opening";

// The first screen of each layout on a phone. Every one carries the title, the date and the venue.

function Tagline({ ctx, className }) {
  if (!ctx.theme.tagline) return null;
  return <p data-text="tagline" className={cn("text-[19px] leading-[28px] text-foreground", className)}>{ctx.theme.tagline}</p>;
}

// Spotlight. The cover stands undimmed in the top of the screen and fades into the page, so the title never sits on a face.
export function FadeOpening({ ctx }) {
  const height = openingHeight(ctx, 0.71);
  return (
    <section
      id="sec-top"
      className="relative flex h-[calc(100svh-76px)] max-h-[780px] min-h-[600px] flex-col justify-end"
      style={height}
    >
      <Cover
        ctx={ctx}
        fill
        className="absolute inset-x-0 top-0 h-[71%] [mask-image:linear-gradient(to_bottom,#000_70%,transparent)] [&_img]:object-top [&_video]:object-top"
      />
      <TopBar ctx={ctx} over />
      <div className={cn("relative space-y-5 px-5 pb-6", height && "pt-20")}>
        <Title ctx={ctx} />
        <Facts ctx={ctx} />
      </div>
    </section>
  );
}

function CoverOpening({ ctx, shape = "aspect-[3/2]" }) {
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      {ctx.event.coverUrl ? <Cover ctx={ctx} className={shape} /> : null}
      <div className="space-y-5 px-5 pt-6">
        <Title ctx={ctx} cap={44} />
        <Facts ctx={ctx} />
      </div>
    </section>
  );
}

// Box office. A short strip of cover, so the prices start on the first screen.
export function CounterOpening({ ctx }) {
  return <CoverOpening ctx={ctx} shape="aspect-[5/2]" />;
}

function CentredOpening({ ctx, tagline, shape = "aspect-[3/2]" }) {
  const f = factsOf(ctx);
  return (
    <section id="sec-top" className="text-center">
      <TopBar ctx={ctx} />
      <div className="space-y-4 px-5 pb-8 pt-5">
        <Title ctx={ctx} cap={48} />
        {tagline ? <Tagline ctx={ctx} className="text-balance" /> : null}
        <p className="text-base leading-[23px] text-text-secondary">
          <span data-text="facts" className="block font-semibold text-foreground">{[f.date, f.time].filter(Boolean).join(", ")}</span>
          <VisitorTime event={ctx.event} text="facts-details" className="block" />
          <span data-text="facts-details" className="block">{[f.venue, f.place].filter(Boolean).join(", ")}</span>
        </p>
      </div>
      {ctx.event.coverUrl ? <Cover ctx={ctx} className={shape} /> : null}
    </section>
  );
}

// Magazine. Headline and standfirst first, then a full-width portrait picture.
export function MagazineOpening({ ctx }) {
  return <CentredOpening ctx={ctx} tagline shape="aspect-[4/5]" />;
}

function PlainOpening({ ctx }) {
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className="space-y-6 px-5 pt-5">
        <Title ctx={ctx} />
        <Facts ctx={ctx} />
      </div>
    </section>
  );
}

function OverCover({ ctx, className, tagline, cap }) {
  const { event } = ctx;
  return (
    <section
      id="sec-top"
      className={cn("relative flex flex-col justify-end has-[[aria-expanded=true]]:z-20", className)}
      style={openingHeight(ctx)}
    >
      <Cover ctx={ctx} fill className="absolute inset-0" />
      {event.coverUrl ? (
        <div aria-hidden data-cover-shade className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/25" />
      ) : null}
      <TopBar ctx={ctx} over />
      <div className="relative space-y-5 px-5 pb-7 pt-20" style={event.coverUrl ? OVER_COVER : undefined}>
        <Title ctx={ctx} cap={cap} />
        {tagline ? <Tagline ctx={ctx} /> : null}
        <Facts ctx={ctx} />
      </div>
    </section>
  );
}

// Agenda. The cover shrinks to a strip and the schedule starts right below it.
export function StripOpening({ ctx }) {
  return <OverCover ctx={ctx} cap={34} className="min-h-[250px]" />;
}

// Split stage. The cover stays pinned while the page slides up over it.
export function PinnedOpening({ ctx }) {
  return <OverCover ctx={ctx} className="sticky top-0 z-0 h-[66svh] min-h-[440px]" />;
}

export function LandingOpening({ ctx }) {
  return <OverCover ctx={ctx} tagline className="min-h-[min(80svh,640px)]" />;
}

const HEROES = {
  classic: CoverOpening,
  centered: CentredOpening,
  minimal: PlainOpening,
  banner: ({ ctx }) => <OverCover ctx={ctx} cap={44} className="min-h-[min(58svh,460px)]" />,
  none: TopBar,
};

// Classic, Anchored nav and App shell open with whichever hero the organiser picked.
export function HeroOpening({ ctx }) {
  const Hero = HEROES[ctx.hero] || CoverOpening;
  return <Hero ctx={ctx} />;
}

function Row({ mark, top, bottom, href }) {
  const Tag = href ? "a" : "div";
  return (
    <Tag href={href} className="flex items-center gap-3.5">
      <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-surface-subtle text-foreground">
        {mark}
      </span>
      <span className="min-w-0 text-base leading-[22px]">
        <span data-text="facts" className="block font-semibold text-foreground">{top}</span>
        {bottom ? <span data-text="facts-details" className="block text-text-secondary">{bottom}</span> : null}
      </span>
    </Tag>
  );
}

const dayOf = (event) => {
  const [, month, day] = String(event.date || "").split("-").map(Number);
  return month && day ? { day, month: MONTHS[month - 1] } : null;
};

const locationLink = (ctx) => {
  const block = ctx.blocks.find((b) => b.type === "location");
  return block ? `#${blockAnchor(block)}` : undefined;
};

// Luma. A square cover on the page, then the date as a calendar leaf and the venue as a pin.
export function LumaOpening({ ctx }) {
  const f = factsOf(ctx);
  const at = dayOf(ctx.event);
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <Cover ctx={ctx} className="mx-5 aspect-square rounded-2xl border border-border" />
      <div className="space-y-4 px-5 pt-6">
        <Title ctx={ctx} cap={36} />
        <Row
          mark={
            at ? (
              <>
                <span className="text-[11px] font-semibold leading-none text-text-secondary">{at.month}</span>
                <span className="pt-0.5 text-lg font-bold leading-none tabular-nums">{at.day}</span>
              </>
            ) : null
          }
          top={f.date}
          bottom={f.times}
        />
        <Row mark={<MapPin aria-hidden className="size-5" />} top={f.venue} bottom={f.place} href={locationLink(ctx)} />
      </div>
    </section>
  );
}

// Glass. The cover fills the screen behind everything; the title sits low on it, above the panel.
export function GlassOpening({ ctx }) {
  const f = factsOf(ctx);
  return (
    <section id="sec-top" className="relative flex min-h-[64svh] flex-col justify-end text-center" style={openingHeight(ctx)}>
      <TopBar ctx={ctx} over />
      <div className="space-y-4 px-5 pb-8 pt-20">
        <Title ctx={ctx} />
        <Tagline ctx={ctx} className="text-balance" />
        <p className="text-base leading-[23px] text-text-secondary">
          <span data-text="facts" className="block font-semibold text-foreground">{[f.date, f.time].filter(Boolean).join(", ")}</span>
          <VisitorTime event={ctx.event} text="facts-details" className="block" />
          <span data-text="facts-details" className="block">{[f.venue, f.place].filter(Boolean).join(", ")}</span>
        </p>
      </div>
    </section>
  );
}

// Gallery wall. The cover and the photos in one strip that runs off the edge of the screen.
export function GalleryOpening({ ctx }) {
  const { event } = ctx;
  const photos = (Array.isArray(event.gallery) ? event.gallery : [])
    .filter(entryUrl)
    .map(galleryItem)
    .filter((it) => it.thumbUrl);
  const frame = cn("aspect-[4/5] shrink-0 snap-start", photos.length ? "w-[86vw]" : "w-full");
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className={cn(STRIP, "gap-1")}>
        <Cover ctx={ctx} className={frame} />
        {/* The strip keeps one height, so the photos take the shape the cover has. */}
        {photos.map((it, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${it.url}-${i}`}
            src={it.thumbUrl}
            alt={`Photo ${i + 1} of ${photos.length}`}
            loading="lazy"
            className={cn("block", frame, fitClass(it.fit))}
            style={shapeOf(ctx)}
          />
        ))}
      </div>
      <div className="space-y-5 px-5 pt-6">
        <Title ctx={ctx} cap={48} />
        <Facts ctx={ctx} />
      </div>
    </section>
  );
}

// Marquee. The name and the date run past in one band; anyone who asked for less motion gets the name standing still.
export function MarqueeOpening({ ctx }) {
  const { event, phone } = ctx;
  const { date } = factsOf(ctx);
  const name = phoneTitle(ctx);
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className="border-y border-border py-5">
        <div aria-hidden className="overflow-hidden motion-reduce:hidden">
          <div
            className="flex w-max animate-[ev-marquee_24s_linear_infinite] leading-none text-foreground"
            // Longer names get more time, so the band always moves at a readable speed.
            style={{ animationDuration: `${Math.round(name.length * 1.1 + 4)}s` }}
          >
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="flex items-baseline whitespace-nowrap">
                <span
                  data-text="title"
                  className="pr-6 uppercase tracking-tight"
                  style={{
                    fontSize: `${Math.round(0.64 * (phone.titleSize || 100))}px`,
                    fontFamily: "var(--ev-font-heading, inherit)",
                    fontWeight: "var(--ev-heading-weight, 700)",
                  }}
                >
                  <MarkedTitle>{name}</MarkedTitle>
                </span>
                <span data-text="facts" className="pr-6 text-xl font-semibold text-text-secondary">{date}</span>
              </span>
            ))}
          </div>
          <style>{`@keyframes ev-marquee { to { transform: translateX(-50%); } }`}</style>
        </div>
        <div className="px-5 motion-safe:sr-only">
          <Title ctx={ctx} />
        </div>
      </div>
      {event.coverUrl ? <Cover ctx={ctx} className="aspect-[4/5]" /> : null}
      <FactRows ctx={ctx} className="px-5 pt-3 [&>div:first-child]:border-t-0" />
    </section>
  );
}

const POSTER_MAX = 132;

// Every line is set as wide as the page. The first size is an estimate; the browser then measures the real letters.
function PosterTitle({ ctx }) {
  const { theme, phone } = ctx;
  const box = useRef(null);
  const name = phoneTitle(ctx);
  const lines = posterLines(name);
  // Every line already fills the width, so this title can only get smaller.
  const scale = Math.min(1, (phone.titleSize || 100) / 100);

  useEffect(() => {
    const fit = () => {
      const width = box.current?.clientWidth;
      const spans = [...(box.current?.children || [])];
      if (!width || !spans.length) return;
      const sizes = spans.map((el) => (parseFloat(getComputedStyle(el).fontSize) * width) / el.offsetWidth);
      // A two-letter line would tower over the rest, so none is more than twice the smallest.
      const limit = Math.min(POSTER_MAX, Math.min(...sizes) * 2);
      spans.forEach((el, i) => {
        el.style.fontSize = `${Math.min(sizes[i], limit) * scale}px`;
      });
    };
    fit();
    document.fonts?.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [name, theme, scale]);

  return (
    <h1 ref={box} className={cn("text-foreground", phone.titleAlign === "center" && "[&>span]:mx-auto")}>
      <MarkedLines
        lines={lines}
        line={(content, line) => (
          <span
            className="block w-max whitespace-nowrap uppercase leading-[0.98] tracking-tight"
            style={{ fontSize: titleFontSize([line.replace(/\s/g, "_")], theme, { cap: 72, scale }) }}
          >
            {content}{" "}
          </span>
        )}
      />
    </h1>
  );
}

// Poster. Type first, the facts as a table, the picture last.
export function PosterOpening({ ctx }) {
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className="px-5 pt-3">
        <PosterTitle ctx={ctx} />
        <FactRows ctx={ctx} className="mt-6 border-b border-border [&>div:first-child]:border-t-2 [&>div:first-child]:border-foreground" />
      </div>
      {ctx.event.coverUrl ? <Cover ctx={ctx} className="mx-5 mt-6 aspect-[4/5] border border-border" /> : null}
    </section>
  );
}

// Split hero. The title on a flat band of the event's colour, with the picture hanging off its lower edge.
export function ShowcaseOpening({ ctx }) {
  const { event, theme } = ctx;
  const { accent, brand, bg } = theme.colors;
  const tokens = bandTokens(accent || brand, "", bg);
  const band = tokens
    ? { ...tokens, "--surface-subtle": tokens.backgroundColor }
    : { backgroundColor: "var(--surface-subtle)" };
  return (
    <section id="sec-top">
      <div style={band} className={event.coverUrl ? "pb-[52vw]" : "pb-8"}>
        <TopBar ctx={ctx} />
        <div className="space-y-4 px-5 pt-3">
          <Title ctx={ctx} />
          <Tagline ctx={ctx} />
        </div>
      </div>
      {event.coverUrl ? <Cover ctx={ctx} className="relative mx-5 -mt-[44vw] aspect-[4/5] rounded-3xl" /> : null}
      <Facts ctx={ctx} className="px-5 pt-6" />
    </section>
  );
}

// Zigzag. The picture runs off the right edge; the section photos below then alternate sides.
export function ZigzagOpening({ ctx }) {
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className="px-5 pb-6 pt-3">
        <Title ctx={ctx} />
      </div>
      <Cover ctx={ctx} className="ml-5 aspect-[4/3]" />
      <Facts ctx={ctx} className="px-5 pt-6" />
    </section>
  );
}

// Every tile also carries `data-card`, for the page's card shadow.
const TILE = "rounded-2xl border border-border bg-surface-subtle";

// Bento. Cover, date and venue as tiles.
export function BentoOpening({ ctx }) {
  const { event } = ctx;
  const f = factsOf(ctx);
  const at = dayOf(event);
  const where = locationLink(ctx);
  const Venue = where ? "a" : "div";
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className="grid grid-cols-2 gap-2 px-2">
        <div data-card className={cn(TILE, "relative col-span-2 flex min-h-[116vw] flex-col justify-end overflow-hidden")} style={openingHeight(ctx)}>
          <Cover ctx={ctx} fill className="absolute inset-0" />
          {event.coverUrl ? (
            <div aria-hidden data-cover-shade className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
          ) : null}
          <div className="relative p-5" style={event.coverUrl ? OVER_COVER : undefined}>
            <Title ctx={ctx} inset={60} />
          </div>
        </div>
        <div data-card className={cn(TILE, "flex min-h-36 flex-col justify-between p-4")}>
          {at ? (
            <p className="flex items-baseline gap-2 font-bold leading-none text-foreground">
              <span className="text-[52px] tabular-nums tracking-tight">{at.day}</span>
              <span className="text-lg">{at.month}</span>
            </p>
          ) : null}
          <p className="text-[15px] leading-5 text-text-secondary">
            <span data-text="facts" className="block">{f.date}</span>
            <span data-text="facts-details" className="block">{f.times}</span>
          </p>
        </div>
        <Venue data-card href={where} className={cn(TILE, "flex min-h-36 flex-col justify-between gap-3 p-4")}>
          <span data-text="facts" className="block break-words text-lg font-semibold leading-6 text-foreground">{f.venue}</span>
          <span data-text="facts-details" className="block text-[15px] leading-5 text-text-secondary">{f.place}</span>
        </Venue>
      </div>
    </section>
  );
}

// Registration first. The event as one summary row, so the tickets start on the first screen.
export function SummaryOpening({ ctx }) {
  const { event } = ctx;
  const f = factsOf(ctx);
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div className="flex gap-4 px-5 pt-1">
        {event.coverUrl ? <Cover ctx={ctx} fill className="size-[104px] shrink-0 rounded-lg" /> : null}
        <div className="min-w-0">
          <Title ctx={ctx} cap={24} inset={160} />
          <p className="pt-2 text-[15px] leading-[21px] text-text-secondary">
            <span data-text="facts" className="block">{[f.date, f.time].filter(Boolean).join(", ")}</span>
            <VisitorTime event={event} text="facts-details" className="block" />
            <span data-text="facts-details" className="block">{[f.venue, f.place].filter(Boolean).join(", ")}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

// Card stack. The first card holds the cover, the title and the facts.
export function StackOpening({ ctx }) {
  return (
    <section id="sec-top">
      <TopBar ctx={ctx} />
      <div data-card className={cn(TILE, "mx-2 overflow-hidden")}>
        <Cover ctx={ctx} className="aspect-[4/3]" />
        <div className="space-y-5 px-5 pb-6 pt-5">
          <Title ctx={ctx} cap={40} inset={60} />
          <Facts ctx={ctx} />
        </div>
      </div>
    </section>
  );
}
