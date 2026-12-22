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
import { Intro, Opening, SectionNav } from "./opening";
import { ScheduleSection } from "./schedule";
import { Dock, TicketsSection } from "./tickets";

const SHORT_TITLES = { faq: "FAQ", register: "Tickets" };

// An organiser's renamed title wins, then the name their own header link gives the section, then ours.
function titleFor(event, type, anchor, links) {
  return (
    customSectionTitle(event, type) ||
    (links || []).find((l) => l.url === `#${anchor}`)?.label ||
    SHORT_TITLES[type] ||
    sectionTitle(event, type)
  );
}

function Section({ id, className, children }) {
  return (
    <section
      id={id}
      className={cn("scroll-mt-[calc(20px+var(--ev-chrome-h,0px))] pt-[60px] empty:hidden", className)}
    >
      {children}
    </section>
  );
}

function PhotoStrip({ event }) {
  const items = (event.gallery || []).filter(entryUrl).map(galleryItem);
  const frame = "block aspect-[3/2] w-[88vw] shrink-0 snap-start";
  return (
    <div className={cn(STRIP, "gap-1 pt-14")}>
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
  const prose = "space-y-3.5 text-base leading-[25px] text-foreground";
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
    default:
      return true;
  }
};

const NAV_TYPES = new Set(["schedule", "guests", "location", "faq"]);

export function SpotlightPhone({ ctx }) {
  const { event, theme, header, blocks, cta } = ctx;
  const [picked, setPicked] = useState(false);
  const links = header.cfg?.links;
  const pick = (index) => {
    cta.setSelected(index);
    setPicked(true);
  };

  const { before, after } = phoneOrder(blocks.filter((b) => hasContent(event, b.type)));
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
    return (
      <Section key={b.id} id={blockAnchor(b)} className={body ? undefined : "px-5"}>
        {body ? body() : b.node}
      </Section>
    );
  };

  const nav = [...before, { type: "register" }, ...after]
    .filter((b) => b.type === "register" || NAV_TYPES.has(b.type))
    .map((b) =>
      b.type === "register" ? { id: "tickets", label: ticketsTitle } : { id: blockAnchor(b), label: titleOf(b) },
    );
  const condensed = isCondensed(theme);

  return (
    <>
      <div
        className="relative z-10 pb-14 text-base"
        style={{
          "--sp-h2": condensed ? "40px" : "32px",
          "--sp-h3": condensed ? "28px" : "24px",
          "--sp-lead": condensed ? "min(32px, 8.2vw)" : "26px",
          "--sp-row": condensed ? "min(21px, 5.4vw)" : "17px",
        }}
      >
        <Opening ctx={ctx} />
        <Intro ctx={ctx} notice={notice} />
        <SectionNav items={nav} />
        {before.map(render)}
        {ctx.parts.gallery ? <PhotoStrip event={event} /> : null}
        <Section id="tickets">
          <TicketsSection
            ctx={ctx}
            title={ticketsTitle}
            note={getSectionNote(event, "register")}
            picked={picked}
            onPick={pick}
          />
        </Section>
        {aboutTickets.map(graphic)}
        {after.map(render)}
        <BeforeYouGo ctx={ctx} footers={footers} />
        {ctx.disclaimerSlot("content", "px-5 pt-14")}
      </div>
      {/* Outside the page's own layer, or the footer would be drawn over it. */}
      <Dock ctx={ctx} picked={picked} />
    </>
  );
}
