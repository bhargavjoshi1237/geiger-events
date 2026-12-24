"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";
import { entryUrl, fitClass, galleryItem, videoEmbed } from "@/lib/events/gallery";
import { isCondensed, phoneOrder } from "@/lib/events/phone_layout";
import { customSectionTitle, sectionTitle } from "@/lib/events/section_titles";
import { GUIDELINE_CATEGORY_MAP } from "@/components/internal/screens/registrations/constants";

import { RichText } from "../../../page_blocks";
import { activeDisclaimer, disclaimerPlacements } from "../../disclaimer";
import { getSectionNote } from "../../section_note";
import { blockAnchor } from "../shared";
import { GuestsSection } from "./guests";
import { Infographic } from "./infographics";
import { Fold, Heading, LinkRow, STRIP, ShowMore } from "./kit";
import { LocationSection } from "./location";
import { Cover, Intro, SectionNav, SectionPicker, TopBar } from "./opening";
import {
  BentoOpening,
  CounterOpening,
  FadeOpening,
  GalleryOpening,
  GlassOpening,
  HeroOpening,
  LandingOpening,
  LumaOpening,
  MagazineOpening,
  MarqueeOpening,
  PinnedOpening,
  PosterOpening,
  ShowcaseOpening,
  StackOpening,
  StripOpening,
  SummaryOpening,
  ZigzagOpening,
} from "./openings";
import { ScheduleSection } from "./schedule";
import { Dock, TicketsSection } from "./tickets";

const SHORT_TITLES = { faq: "FAQ", register: "Tickets" };

// An organiser's renamed title wins, then the name their own header link gives the section, then ours.
function titleFor(event, type, anchor, links) {
  return (
    customSectionTitle(event, type) ||
    (links || []).find((l) => l.url === `#${anchor}`)?.label ||
    (event.locale?.startsWith("en") === false ? "" : SHORT_TITLES[type]) ||
    sectionTitle(event, type)
  );
}

function Section({ id, className, children }) {
  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-[calc(var(--sp-jump)+var(--ev-chrome-h,0px)+var(--sp-bar,0px))] pt-[60px] empty:hidden",
        className,
      )}
    >
      {children}
    </section>
  );
}

function PhotoStrip({ event, className }) {
  const items = (event.gallery || []).filter(entryUrl).map(galleryItem);
  const frame = "block aspect-[3/2] w-[88vw] shrink-0 snap-start";
  return (
    <div className={cn(STRIP, "gap-1 pt-14", className)}>
      {items.map((item, i) => {
        const key = `${item.url}-${i}`;
        const label = `${i + 1} of ${items.length}`;
        if (item.kind === "image") {
          // eslint-disable-next-line @next/next/no-img-element
          return <img key={key} src={item.url} alt={`Photo ${label}`} loading="lazy" className={cn(frame, fitClass(item.fit))} />;
        }
        // Videos wait for a tap here, whatever their autoplay setting: this strip is mostly scrolled past.
        return item.format === "youtube" ? (
          <iframe
            key={key}
            src={videoEmbed(item.url)?.embedUrl}
            title={`Video ${label}`}
            loading="lazy"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            className={frame}
          />
        ) : (
          <video key={key} src={item.url} aria-label={`Video ${label}`} controls playsInline preload="metadata" className={cn(frame, "bg-black object-contain")} />
        );
      })}
    </div>
  );
}

// A description that opens with its own headline uses it as the section title, and folds after two paragraphs.
function About({ event, title, note }) {
  const parts = String(event.description || "").trim().split(/\n{2,}/).filter((p) => p.trim());
  const headline = /^#{1,2}\s+(.+)$/.exec(parts[0] || "")?.[1];
  const body = headline ? parts.slice(1) : parts;
  const long = body.slice(2).join("\n\n").length > 300;
  const prose = "space-y-3.5 text-[length:var(--sp-prose,16px)] leading-[1.56] text-foreground";
  return (
    <>
      <Heading small note={note}>{headline || title}</Heading>
      <div className="px-5 pt-3.5">
        <RichText source={(long ? body.slice(0, 2) : body).join("\n\n")} className={prose} />
        {long ? (
          <Fold title="Keep reading" className="border-t-0">
            <RichText source={body.slice(2).join("\n\n")} className={prose} />
          </Fold>
        ) : null}
      </div>
    </>
  );
}

function Highlights({ items, title, note }) {
  return (
    <>
      <Heading small note={note}>{title}</Heading>
      <div className="px-5 pt-4">
        <ShowMore items={items} limit={3}>
          {(h, i) => (
            <div key={h.id || i} className="pb-5">
              <p className="text-[17px] font-semibold leading-[23px] text-foreground">{h.title}</p>
              {h.detail ? <p className="pt-0.5 text-[15px] leading-[23px] text-text-secondary">{h.detail}</p> : null}
            </div>
          )}
        </ShowMore>
      </div>
    </>
  );
}

function Faq({ items, title, note }) {
  return (
    <>
      <Heading note={note}>{title}</Heading>
      <div className="px-5 pt-3.5">
        <div className="border-b border-border">
          <ShowMore items={items} limit={5} noun="questions">
            {(f, i) => (
              <Fold key={f.id || i} title={f.q}>
                <RichText source={f.a} className="text-[15px] leading-[23px] text-text-secondary" />
              </Fold>
            )}
          </ShowMore>
        </div>
      </div>
    </>
  );
}

const GUIDELINE_LABELS = { safety: "Entry rules" };

// Everything a visitor checks once: the sidebar's cards and the organiser's link list, folded into one section.
function BeforeYouGo({ ctx, footers }) {
  const { event, sidebarNodes, guidelines, regQuestions, meta } = ctx;
  const shows = (type) => sidebarNodes.some((b) => b.type === type);
  const groups = new Map();
  if (shows("guidelines")) {
    for (const g of guidelines) {
      const label = GUIDELINE_CATEGORY_MAP[g.category]?.label || GUIDELINE_LABELS[g.category] || sectionTitle(event, "guidelines");
      groups.set(label, [...(groups.get(label) || []), g]);
    }
  }
  const questions = shows("atregistration") ? regQuestions : [];
  const links = footers.flatMap((b) => (Array.isArray(b.props?.items) ? b.props.items : [])).filter((l) => l?.title);
  const facts = shows("goodtoknow")
    ? [event.type, meta.language, event.capacity > 0 ? `Capacity ${event.capacity.toLocaleString("en-US")}` : ""].filter(Boolean)
    : [];
  const notes = footers.map((b) => String(b.props?.note || "").trim()).filter(Boolean);
  if (!groups.size && !questions.length && !links.length && !facts.length && !notes.length) return null;

  return (
    <Section id="before-you-go">
      <Heading small>{footers[0]?.props?.title || sectionTitle(event, "goodtoknow")}</Heading>
      <div className="px-5 pt-3">
        <div className="border-b border-border">
          {[...groups].map(([label, list]) => (
            <Fold key={label} title={label}>
              {list.map((g, i) => (
                <p key={g.id || i} className="pb-3">
                  <span className="block font-semibold text-foreground">{g.label}</span>
                  {g.detail}
                </p>
              ))}
            </Fold>
          ))}
          {questions.length ? (
            <Fold title={sectionTitle(event, "atregistration")}>
              {questions.map((q) => (
                <p key={q} className="py-1">
                  {q}
                </p>
              ))}
            </Fold>
          ) : null}
          {links.map((l, i) =>
            l.link ? (
              <LinkRow key={i} href={l.link}>
                {l.title}
              </LinkRow>
            ) : (
              <p key={i} className="border-t border-border py-4 text-base font-semibold text-foreground">
                {l.title}
              </p>
            ),
          )}
        </div>
        <div className="space-y-2 pt-4 text-sm leading-[21px] text-text-secondary">
          {facts.length ? <p>{facts.join(", ")}</p> : null}
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      </div>
    </Section>
  );
}

const hasContent = (event, type) => {
  const filled = (list, keep) => (Array.isArray(list) ? list : []).some(keep);
  switch (type) {
    case "about":
      return Boolean(String(event.description || "").trim());
    case "expect":
      return filled(event.highlights, (h) => h?.title);
    case "schedule":
      return filled(event.schedule, Boolean);
    case "guests":
      return filled(event.guests, (g) => g?.name || g?.image);
    case "faq":
      return filled(event.faq, (f) => f?.q);
    case "speakers":
      return filled(event.speakers ?? event.speakerIds, Boolean);
    case "ondemand":
      return filled(event.videos, (v) => v?.url);
    case "stays":
      return filled(event.stays ?? event.stayIds, Boolean);
    default:
      return true;
  }
};

const NAV_TYPES = new Set(["schedule", "speakers", "guests", "location", "faq"]);

// How the sections below the opening are set apart from each other.
const FRAMES = {
  plain: { jump: "20px" },
  // Each section is a card.
  cards: {
    jump: "60px",
    body: "space-y-2 px-2 pt-2 [&>section]:overflow-hidden [&>section]:rounded-2xl [&>section]:border [&>section]:border-border [&>section]:bg-surface-subtle [&>section]:py-7 [&>section>*]:[--surface-subtle:var(--surface-active)]",
    photos: "overflow-y-hidden rounded-2xl pt-0",
  },
  // Every second section sits on a full-width tint.
  bands: {
    jump: "36px",
    body: "pt-7 [&>section]:py-12 [&>section:nth-of-type(even)]:bg-surface-subtle [&>section:nth-of-type(even)>*]:[--surface-subtle:var(--surface-active)]",
    photos: "py-12",
  },
  // A heavy line opens each section.
  rules: {
    jump: "60px",
    body: "[&>section]:mt-12 [&>section]:border-t-2 [&>section]:border-foreground [&>section]:pt-7",
    photos: "pt-12",
  },
  // Only the tickets stand on a tint.
  counter: {
    jump: "20px",
    body: "[&>#tickets]:mt-7 [&>#tickets]:border-y [&>#tickets]:border-border [&>#tickets]:bg-surface-subtle [&>#tickets]:pb-8 [&>#tickets]:pt-10 [&>#tickets>*]:[--surface-subtle:var(--surface-active)]",
  },
};

// The glass panel is dark whatever the event's theme, because the cover behind it is dimmed.
const GLASS = {
  color: "#ffffff",
  "--background": "#121214",
  "--foreground": "#ffffff",
  "--text-secondary": "#c4c4ca",
  "--text-tertiary": "#93939b",
  "--muted-foreground": "#c4c4ca",
  "--border": "rgb(255 255 255 / 0.18)",
  "--border-strong": "rgb(255 255 255 / 0.36)",
  "--surface-subtle": "#1c1c1f",
  "--surface-card": "#232327",
  "--surface-active": "#2b2b30",
  "--surface-hover": "#2b2b30",
};

// What makes each layout itself on a phone. `order` is what comes first, tickets included; `taglineUp` means the opening
// already shows the tagline; `lateIntro` keeps the hosts out of the way until after the tickets.
const LOOKS = {
  classic: { Opening: HeroOpening, order: ["about", "tickets"] },
  luma: { Opening: LumaOpening, order: ["tickets", "about"] },
  anchored: { Opening: HeroOpening, order: ["about", "schedule", "tickets"], Nav: SectionPicker },
  agenda: { Opening: StripOpening, order: ["schedule", "tickets"], lateIntro: true },
  appshell: { Opening: HeroOpening, order: ["about", "schedule", "tickets"], pinnedBar: true },
  spotlight: { Opening: FadeOpening, order: ["schedule", "tickets"] },
  split: { Opening: PinnedOpening, order: ["about", "tickets"], sheet: "relative z-10 bg-background" },
  glass: {
    Opening: GlassOpening,
    order: ["about", "schedule", "tickets"],
    taglineUp: true,
    tokens: GLASS,
    sheet: "mx-2 rounded-3xl border border-border bg-black/70",
  },
  gallery: { Opening: GalleryOpening, order: ["about", "tickets"], photos: false },
  marquee: { Opening: MarqueeOpening, order: ["guests", "schedule", "tickets"] },
  magazine: { Opening: MagazineOpening, order: ["about", "expect", "tickets"], taglineUp: true, vars: { "--sp-prose": "18px" } },
  poster: { Opening: PosterOpening, order: ["schedule", "guests", "tickets"], frame: "rules" },
  showcase: { Opening: ShowcaseOpening, order: ["about", "guests", "tickets"], taglineUp: true },
  landing: { Opening: LandingOpening, order: ["about", "expect", "infographics", "tickets"], taglineUp: true, frame: "bands" },
  zigzag: { Opening: ZigzagOpening, order: ["about", "expect", "schedule", "tickets"], photos: false, sidePhotos: true },
  bento: { Opening: BentoOpening, order: ["tickets", "schedule"], frame: "cards" },
  checkout: { Opening: SummaryOpening, order: ["tickets"], lateIntro: true },
  boxoffice: { Opening: CounterOpening, order: ["tickets"], lateIntro: true, frame: "counter", board: true },
  stack: { Opening: StackOpening, order: ["tickets", "about"], frame: "cards" },
};

// Heading sizes. Cards are narrower, so everything in them steps down.
function typeSizes(condensed, small) {
  const [h2, h3, lead, row] = condensed
    ? small
      ? ["34px", "26px", "min(28px, 7.4vw)", "min(19px, 5vw)"]
      : ["40px", "28px", "min(32px, 8.2vw)", "min(21px, 5.4vw)"]
    : small
      ? ["28px", "22px", "24px", "16px"]
      : ["32px", "24px", "26px", "17px"];
  return { "--sp-h2": h2, "--sp-h3": h3, "--sp-lead": lead, "--sp-row": row };
}

// Zigzag's photos lead a section from alternating edges of the screen, each used once.
function SidePhoto({ src, right }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      className={cn("mb-6 block aspect-[3/2] w-[84vw] object-cover", right && "ml-auto")}
    />
  );
}

export function PhonePage({ layout, ctx: page }) {
  const look = LOOKS[layout] || LOOKS.classic;
  const { Opening, Nav = SectionNav } = look;
  const frame = FRAMES[look.frame || "plain"];
  const ctx = { ...page, pinnedBar: look.pinnedBar };
  const { event, theme, themed, header, blocks, cta } = ctx;
  const [picked, setPicked] = useState(false);
  const links = header.cfg?.links;
  const pick = (index) => {
    cta.setSelected(index);
    setPicked(true);
  };

  const { before, after } = phoneOrder(blocks.filter((b) => hasContent(event, b.type)), look.order);
  const titleOf = (b) => titleFor(event, b.type, blockAnchor(b), links);
  const ticketsTitle = titleFor(event, "register", "tickets", null);

  const graphics = (Array.isArray(event.infographics) ? event.infographics : []).filter((g) => g?.type);
  const footers = graphics.filter((g) => g.type === "footer");
  // A story that points at the tickets sits right under them; the rest keep their own order.
  const aboutTickets = graphics.filter((g) => g.type === "split" && g.props?.ctaUrl === "#tickets");
  const others = graphics.filter((g) => !footers.includes(g) && !aboutTickets.includes(g));
  const graphic = (g, i) => (
    <Section key={g.id || i}>
      <Infographic block={g} event={event} theme={theme} />
    </Section>
  );

  const disclaimer = activeDisclaimer(event);
  const placed = disclaimerPlacements(disclaimer);
  const notice = disclaimer && placed.some((p) => ["top", "hero"].includes(p)) ? disclaimer.text : "";
  const tagline = look.taglineUp ? "" : theme.tagline;

  const shots = look.sidePhotos
    ? (Array.isArray(event.gallery) ? event.gallery : []).map((g) => galleryItem(g).thumbUrl).filter(Boolean)
    : [];
  const withPhoto = [...before, ...after].filter((b) => b.type !== "infographics");

  const render = (b) => {
    if (b.type === "infographics") return others.map(graphic);
    const props = { title: titleOf(b), note: getSectionNote(event, b.type) };
    const body = {
      schedule: () => <ScheduleSection event={event} {...props} />,
      guests: () => <GuestsSection ctx={ctx} {...props} />,
      about: () => <About event={event} {...props} />,
      expect: () => <Highlights items={event.highlights.filter((h) => h?.title)} {...props} />,
      location: () => <LocationSection event={event} {...props} />,
      faq: () => <Faq items={event.faq.filter((f) => f?.q)} {...props} />,
    }[b.type];
    const at = withPhoto.indexOf(b);
    return (
      <Section key={b.id} id={blockAnchor(b)} className={body ? undefined : "px-5"}>
        {body && shots[at] ? <SidePhoto src={shots[at]} right={at % 2 === 1} /> : null}
        {body ? body() : b.node}
      </Section>
    );
  };

  const nav = [...before, { type: "register" }, ...after]
    .filter((b) => b.type === "register" || NAV_TYPES.has(b.type))
    .map((b) =>
      b.type === "register" ? { id: "tickets", label: ticketsTitle } : { id: blockAnchor(b), label: titleOf(b) },
    );
  const cards = look.frame === "cards";
  const intro = look.lateIntro ? (
    <Intro ctx={ctx} notice={notice} />
  ) : (
    <Intro ctx={ctx} tagline={tagline} host notice={notice} />
  );

  return (
    <>
      {look.tokens ? (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-lvh">
          <Cover ctx={ctx} className="h-full" />
          <div className="absolute inset-0 bg-black/55" />
        </div>
      ) : null}
      <div
        className={cn(
          "relative z-10 text-base",
          // Without an event theme nothing else gives the headings their weight.
          !themed && "[&_h1]:font-bold [&_h1]:tracking-tight [&_h2]:font-bold [&_h2]:tracking-tight [&_h3]:font-semibold",
        )}
        style={{
          ...typeSizes(isCondensed(theme), cards),
          "--sp-jump": frame.jump,
          ...(look.pinnedBar ? { "--sp-bar": "57px" } : null),
          ...look.vars,
          ...look.tokens,
        }}
      >
        {look.pinnedBar ? <TopBar ctx={ctx} pinned /> : null}
        <Opening ctx={ctx} />
        <div className={cn("pb-14", look.sheet)}>
          {cards ? null : intro}
          <Nav items={nav} />
          <div className={frame.body}>
            {cards ? intro : null}
            {before.map(render)}
            {ctx.parts.gallery && look.photos !== false ? <PhotoStrip event={event} className={frame.photos} /> : null}
            <Section id="tickets">
              <TicketsSection
                ctx={ctx}
                title={ticketsTitle}
                note={getSectionNote(event, "register")}
                picked={picked}
                onPick={pick}
                board={look.board}
              />
            </Section>
            {look.lateIntro ? <Intro ctx={ctx} tagline={tagline} host /> : null}
            {aboutTickets.map(graphic)}
            {after.map(render)}
            <BeforeYouGo ctx={ctx} footers={footers} />
            {ctx.disclaimerSlot("content", "px-5 pt-14")}
          </div>
        </div>
      </div>
      {/* Outside the page's own layer, or the footer would be drawn over it. */}
      <div className="contents" style={look.tokens}>
        <Dock ctx={ctx} picked={picked} />
      </div>
    </>
  );
}
