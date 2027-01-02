"use client";

import { Fragment, useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import { entryUrl, fitClass, galleryItem, videoEmbed } from "@/lib/events/gallery";
import { phoneSection, showsOnPhone } from "@/lib/events/phone_design";
import { isCondensed, phoneSequence } from "@/lib/events/phone_layout";
import { phoneParts, spaceOf } from "@/lib/events/page_look";
import { pageText } from "@/lib/events/page_text";
import { pageLocale } from "@/lib/events/when";
import { customSectionTitle, sectionTitle } from "@/lib/events/section_titles";
import { GUIDELINE_CATEGORY_MAP } from "@/components/internal/screens/registrations/constants";

import { RichText } from "../../../page_blocks";
import { activeDisclaimer, disclaimerPlacements } from "../../disclaimer";
import { fillTokens } from "../../section_frame";
import { getSectionNote } from "../../section_note";
import { blockAnchor } from "../shared";
import { GuestsSection } from "./guests";
import { Infographic } from "./infographics";
import { Fold, FoldedSection, Heading, LinkRow, STRIP, ShowMore } from "./kit";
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

function Section({ id, className, style, children }) {
  return (
    <section
      id={id}
      style={style}
      className={cn(
        "scroll-mt-[calc(var(--sp-jump)+var(--ev-chrome-h,0px)+var(--sp-bar,0px))] pt-[60px] empty:hidden",
        className,
      )}
    >
      {children}
    </section>
  );
}

function Photos({ event, className, grid }) {
  const items = (event.gallery || []).filter(entryUrl).map(galleryItem);
  // One big picture over pairs of small ones, so an odd number still ends on a full row.
  const frame = grid ? "block aspect-square w-full first:nth-last-[odd]:col-span-2 first:nth-last-[odd]:aspect-[3/2]" : "block aspect-[3/2] w-[88vw] shrink-0 snap-start";
  return (
    <div className={cn(grid ? "grid grid-cols-2" : STRIP, "gap-1 pt-14", className)}>
      {items.map((item, i) => {
        const key = `${item.url}-${i}`;
        const label = `${i + 1} of ${items.length}`;
        if (item.kind === "image") {
          // eslint-disable-next-line @next/next/no-img-element
          return <img key={key} src={item.url} alt={`Photo ${label}`} loading="lazy" className={cn(frame, fitClass(item.fit))} />;
        }
        // Videos wait for a tap here, whatever their autoplay setting: this part is mostly scrolled past.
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
        <div data-text="about"><RichText source={(long ? body.slice(0, 2) : body).join("\n\n")} className={prose} /></div>
        {long ? (
          <Fold text="about" body="about" title="Keep reading" className="border-t-0">
            <RichText source={body.slice(2).join("\n\n")} className={prose} />
          </Fold>
        ) : null}
      </div>
    </>
  );
}

// `first` is how many a phone shows before "Show more", 0 for all.
const upTo = (first, usual, items) => (first === 0 ? items.length : (first ?? usual));

function Highlights({ items, title, note, first }) {
  return (
    <>
      <Heading small note={note}>{title}</Heading>
      <div className="px-5 pt-4">
        <ShowMore items={items} limit={upTo(first, 3, items)}>
          {(h, i) => (
            <div key={h.id || i} className="pb-5">
              <p data-text="expect" className="text-[17px] font-semibold leading-[23px] text-foreground">{h.title}</p>
              {h.detail ? <p data-text="expect-details" className="pt-0.5 text-[15px] leading-[23px] text-text-secondary">{h.detail}</p> : null}
            </div>
          )}
        </ShowMore>
      </div>
    </>
  );
}

function Faq({ items, title, note, first }) {
  return (
    <>
      <Heading note={note}>{title}</Heading>
      <div className="px-5 pt-3.5">
        <div data-closing className="border-b border-border">
          <ShowMore items={items} limit={upTo(first, 5, items)} noun="questions">
            {(f, i) => (
              <Fold key={f.id || i} text="faq" title={f.q}>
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
  const shown = phoneParts(ctx.theme, ctx.phone);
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
    ? [
        shown.format !== false && pageText(event, event.type),
        shown.language !== false && meta.language,
        shown.capacity !== false && event.capacity > 0 && `${sectionTitle(event, "capacity")} ${event.capacity.toLocaleString(pageLocale(event))}`,
      ].filter(Boolean)
    : [];
  const notes = footers.map((b) => String(b.props?.note || "").trim()).filter(Boolean);
  if (!groups.size && !questions.length && !links.length && !facts.length && !notes.length) return null;

  return (
    <Section id="before-you-go">
      <Heading small>{footers[0]?.props?.title || sectionTitle(event, "goodtoknow")}</Heading>
      <div className="px-5 pt-3">
        <div data-closing className="border-b border-border">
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
              <p key={i} data-text="rows" className="border-t border-border py-4 text-base font-semibold text-foreground">
                {l.title}
              </p>
            ),
          )}
        </div>
        <div data-text="notes" className="space-y-2 pt-4 text-sm leading-[21px] text-text-secondary">
          {facts.length ? <p>{facts.join(", ")}</p> : null}
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      </div>
    </Section>
  );
}

export const hasContent = (event, type) => {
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
    case "whosgoing":
      return Number(event.sold) > 0;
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
  // A heavy line opens each section, so the lists above it don't close with one of their own.
  rules: {
    jump: "60px",
    body: "[&>section]:mt-12 [&>section]:border-t-2 [&>section]:border-foreground [&>section]:pt-7 [&_[data-closing]]:border-b-0",
    photos: "pt-12",
  },
  // Only the tickets stand on a tint.
  counter: {
    jump: "20px",
    body: "[&>#tickets]:mt-7 [&>#tickets]:border-y [&>#tickets]:border-border [&>#tickets]:bg-surface-subtle [&>#tickets]:pb-8 [&>#tickets]:pt-10 [&>#tickets>*]:[--surface-subtle:var(--surface-active)] [&>#tickets_[data-closing]]:border-b-0",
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

// A section's own background on a phone. In a frame that already spaces its sections out, a filled one needs no room of its own.
function backgroundOf(kind, colors, spaced) {
  const filled = cn("[&>*]:[--surface-subtle:var(--surface-active)]", !spaced && "mt-14 py-10");
  if (kind === "plain") return { className: "bg-transparent!" };
  if (kind === "shaded") return { className: cn("bg-surface-subtle!", filled) };
  const tokens = fillTokens(kind, colors);
  return tokens ? { className: filled, style: tokens } : {};
}

// More or less room around a section, counted from what its frame gives it. Filled sections and ruled ones are set apart by their margin, the others by their padding.
function roomOf({ above, below }, frame, filled) {
  const [top, bottom] = [spaceOf(above), spaceOf(below)];
  const room = {
    cards: { marginTop: Math.max(top, 0), marginBottom: 8 + Math.max(bottom, 0) },
    bands: { paddingTop: 48 + top, paddingBottom: 48 + bottom },
    rules: { marginTop: 48 + top, marginBottom: bottom },
  }[frame] || { ...(filled ? { marginTop: 56 + top } : { paddingTop: 60 + top }), marginBottom: bottom };
  const wanted = Object.entries(room).filter(([key]) => (key.endsWith("Top") ? above : below));
  return Object.fromEntries(wanted);
}

// What makes each layout itself on a phone; what each one puts first is in PHONE_LEADS. `taglineUp` means the opening
// already shows the tagline; `lateIntro` keeps the hosts out of the way until after the tickets.
const LOOKS = {
  classic: { Opening: HeroOpening },
  luma: { Opening: LumaOpening },
  anchored: { Opening: HeroOpening, Nav: SectionPicker },
  agenda: { Opening: StripOpening, lateIntro: true },
  appshell: { Opening: HeroOpening, pinnedBar: true },
  spotlight: { Opening: FadeOpening },
  split: { Opening: PinnedOpening, sheet: "relative z-10 bg-background" },
  glass: {
    Opening: GlassOpening,
    taglineUp: true,
    tokens: GLASS,
    sheet: "mx-2 rounded-3xl border border-border bg-black/70",
  },
  gallery: { Opening: GalleryOpening, photos: false },
  marquee: { Opening: MarqueeOpening },
  magazine: { Opening: MagazineOpening, taglineUp: true, vars: { "--sp-prose": "18px" } },
  poster: { Opening: PosterOpening, frame: "rules" },
  showcase: { Opening: ShowcaseOpening, taglineUp: true },
  landing: { Opening: LandingOpening, taglineUp: true, frame: "bands" },
  zigzag: { Opening: ZigzagOpening, photos: false, sidePhotos: true },
  bento: { Opening: BentoOpening, frame: "cards" },
  checkout: { Opening: SummaryOpening, lateIntro: true },
  boxoffice: { Opening: CounterOpening, lateIntro: true, frame: "counter", tickets: "prices" },
  stack: { Opening: StackOpening, frame: "cards" },
};

// Heading sizes. Cards are narrower, so everything in them steps down.
function typeSizes(condensed, small, scale = 100) {
  const [h2, h3, lead, row] = condensed
    ? small
      ? ["34px", "26px", "min(28px, 7.4vw)", "min(19px, 5vw)"]
      : ["40px", "28px", "min(32px, 8.2vw)", "min(21px, 5.4vw)"]
    : small
      ? ["28px", "22px", "24px", "16px"]
      : ["32px", "24px", "26px", "17px"];
  const sized = (size) => (scale === 100 ? size : `max(17px, calc(${size} * ${scale / 100}))`);
  return { "--sp-h2": sized(h2), "--sp-h3": sized(h3), "--sp-lead": sized(lead), "--sp-row": row };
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

// The event and theme as a phone shows them: its own picture, and without the parts the organiser hid here.
function usePhoneContext(page, pinnedBar) {
  const { event, theme, phone, hero } = page;
  const { coverUrl, cover, tagline } = phone;
  // Some layouts show photos outside the gallery too, and hiding it on phones means all of them.
  const photos = showsOnPhone(phone, { type: "gallery" });
  const own = useMemo(() => {
    if (!coverUrl && cover !== false && photos) return event;
    return { ...event, coverUrl: cover === false ? "" : coverUrl || event.coverUrl, gallery: photos ? event.gallery : [] };
  }, [event, coverUrl, cover, photos]);
  const look = useMemo(() => (tagline === false ? { ...theme, tagline: "" } : theme), [theme, tagline]);
  return { ...page, event: own, theme: look, hero: phone.hero || hero, pinnedBar };
}

const BAR = 57;
const DOCK = 77;

export function PhonePage({ layout, ctx: page }) {
  const look = LOOKS[layout] || LOOKS.classic;
  const { Opening, Nav = SectionNav } = look;
  const frame = FRAMES[look.frame || "plain"];
  const ctx = usePhoneContext(page, look.pinnedBar);
  const { event, theme, themed, header, blocks, cta, phone } = ctx;
  const [picked, setPicked] = useState(false);
  const links = header.cfg?.links;
  const pick = (index) => {
    cta.setSelected(index);
    setPicked(true);
  };

  const gallery = Boolean(ctx.parts.gallery) && (look.photos !== false || Boolean(phone.gallery)) && showsOnPhone(phone, { type: "gallery" });
  const sequence = phoneSequence(blocks.filter((b) => hasContent(event, b.type) && showsOnPhone(phone, b)), { layout, order: phone.order, gallery });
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
  const host = phone.host !== false;
  const paint = (b) => {
    const settings = phoneSection(phone, b);
    const fill = backgroundOf(settings.background, theme.colors, look.frame === "cards" || look.frame === "bands");
    return { ...fill, style: { ...fill.style, ...roomOf(settings, look.frame, Boolean(settings.background) && settings.background !== "plain") } };
  };

  const shots = look.sidePhotos
    ? (Array.isArray(event.gallery) ? event.gallery : []).map((g) => galleryItem(g).thumbUrl).filter(Boolean)
    : [];
  const withPhoto = sequence.filter((b) => !["infographics", "tickets", "gallery"].includes(b.type));

  const tickets = (b) => (
    <Fragment key={b.id}>
      <Section id="tickets" {...paint(b)}>
        <TicketsSection
          ctx={ctx}
          title={ticketsTitle}
          note={getSectionNote(event, "register")}
          picked={picked}
          onPick={pick}
          view={phone.tickets || look.tickets}
        />
      </Section>
      {look.lateIntro ? <Intro ctx={ctx} tagline={tagline} host={host} /> : null}
      {aboutTickets.map(graphic)}
    </Fragment>
  );

  const render = (b) => {
    if (b.type === "tickets") return tickets(b);
    if (b.type === "gallery") return <Photos key={b.id} event={event} className={frame.photos} grid={phone.gallery === "grid"} />;
    if (b.type === "infographics") return others.map(graphic);
    const { first, closed } = phoneSection(phone, b);
    const props = { title: titleOf(b), note: getSectionNote(event, b.type), first };
    const body = {
      schedule: () => <ScheduleSection event={event} {...props} />,
      guests: () => <GuestsSection ctx={ctx} {...props} />,
      about: () => <About event={event} {...props} />,
      expect: () => <Highlights items={event.highlights.filter((h) => h?.title)} {...props} />,
      location: () => <LocationSection event={event} map={phone.map} {...props} />,
      faq: () => <Faq items={event.faq.filter((f) => f?.q)} {...props} />,
    }[b.type];
    const at = withPhoto.indexOf(b);
    const own = paint(b);
    return (
      <Section key={b.id} id={blockAnchor(b)} className={cn(!body && "px-5", own.className)} style={own.style}>
        {body && shots[at] ? <SidePhoto src={shots[at]} right={at % 2 === 1} /> : null}
        {body && closed ? <FoldedSection id={blockAnchor(b)}>{body()}</FoldedSection> : body ? body() : b.node}
      </Section>
    );
  };

  const nav = sequence
    .filter((b) => b.type === "tickets" || NAV_TYPES.has(b.type))
    .map((b) => (b.type === "tickets" ? { id: "tickets", label: ticketsTitle } : { id: blockAnchor(b), label: titleOf(b) }));
  const cards = look.frame === "cards";
  const intro = look.lateIntro ? (
    <Intro ctx={ctx} notice={notice} />
  ) : (
    <Intro ctx={ctx} tagline={tagline} host={host} notice={notice} />
  );
  const buyOnTop = phone.buyBar === "top";
  const bar = look.pinnedBar ? BAR : 0;

  return (
    <>
      {look.tokens ? (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-lvh">
          <Cover ctx={ctx} fill className="h-full" />
          <div data-cover-shade className="absolute inset-0 bg-black/55" />
        </div>
      ) : null}
      <div
        className={cn(
          "relative z-10 text-base",
          // Without an event theme nothing else gives the headings their weight.
          !themed && "[&_h1]:font-bold [&_h1]:tracking-tight [&_h2]:font-bold [&_h2]:tracking-tight [&_h3]:font-semibold",
        )}
        style={{
          ...typeSizes(isCondensed(theme), cards, phone.headingSize),
          "--sp-jump": frame.jump,
          "--sp-above-dock": `${bar}px`,
          "--sp-bar": `${bar + (buyOnTop ? DOCK : 0)}px`,
          ...look.vars,
          ...look.tokens,
        }}
      >
        {look.pinnedBar ? <TopBar ctx={ctx} pinned /> : null}
        <Opening ctx={ctx} />
        <div className={cn("pb-14", look.sheet)}>
          {buyOnTop ? <Dock ctx={ctx} picked={picked} top /> : null}
          {cards ? null : intro}
          <Nav items={nav} />
          <div data-cards={cards || undefined} className={frame.body}>
            {cards ? intro : null}
            {sequence.map(render)}
            <BeforeYouGo ctx={ctx} footers={footers} />
            {ctx.disclaimerSlot("content", "px-5 pt-14")}
          </div>
        </div>
      </div>
      {/* Outside the page's own layer, or the footer would be drawn over it. */}
      {buyOnTop ? null : (
        <div className="contents" style={look.tokens}>
          <Dock ctx={ctx} picked={picked} />
        </div>
      )}
    </>
  );
}
