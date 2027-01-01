"use client";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@geiger/ui/accordion";
import { cn } from "@/lib/utils";
import { linkProps } from "@/lib/events/ctas";
import { splitDash } from "@/lib/events/phone_layout";
import { bandTokens } from "@/lib/events/theme";

import { BODY_TYPE, Heading, Portrait, STRIP } from "./kit";

const listOf = (props, keep) => (Array.isArray(props.items) ? props.items : []).filter(keep);

function MoreLink({ href, label }) {
  if (!href) return null;
  return (
    <a {...linkProps(href)} className="inline-block py-2 text-[15px] font-semibold text-foreground underline underline-offset-4">
      {label || "Learn more"}
    </a>
  );
}

// Showcase cards as rows: the words beside the photo, never on top of it.
function ShowcaseRows({ props }) {
  const items = listOf(props, (it) => it?.title || it?.image);
  if (!items.length) return null;
  return (
    <>
      {props.title ? <Heading small>{props.title}</Heading> : null}
      <div className="px-5 pt-3.5">
        {items.map((it, i) => {
          const [first, second] = splitDash(it.title);
          const href = it.link || it.ctaUrl;
          const body = (
            <span className="flex w-full items-start gap-4 text-left">
              <span className={cn(BODY_TYPE, "min-w-0 flex-1 font-normal")}>
                <span data-text="blocks" className="block text-[17px] font-semibold leading-[23px] text-foreground">{second || first}</span>
                {second ? <span data-text="blocks-details" className="block text-[15px] leading-[21px] text-foreground">{first}</span> : null}
                {it.text ? <span data-text="blocks-details" className="mt-1 block text-sm leading-5 text-text-secondary">{it.text}</span> : null}
              </span>
              {it.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.image} alt="" loading="lazy" className="block h-[104px] w-[124px] shrink-0 object-cover" />
              ) : null}
            </span>
          );
          if (!it.details) {
            return (
              <div key={i} className="border-t border-border py-3.5">
                {body}
                <MoreLink href={href} label={it.ctaLabel} />
              </div>
            );
          }
          return (
            <Accordion key={i} type="single" collapsible>
              <AccordionItem value="more" className="border-b-0 border-t border-border">
                <AccordionTrigger className="rounded-none py-3.5 hover:no-underline [&>svg]:hidden">{body}</AccordionTrigger>
                <AccordionContent className="pb-4 text-[15px] leading-[23px] text-text-secondary">
                  <p data-text="blocks-details" className="whitespace-pre-line">{it.details}</p>
                  <MoreLink href={href} label={it.ctaLabel} />
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          );
        })}
      </div>
    </>
  );
}

function CarouselStrip({ props }) {
  const items = listOf(props, (it) => it?.title || it?.image || it?.text);
  if (!items.length) return null;
  return (
    <>
      {props.title ? <Heading small>{props.title}</Heading> : null}
      <div className={cn(STRIP, "scroll-px-5 gap-3 px-5 pt-[18px]")}>
        {items.map((it, i) => {
          const [first, second] = splitDash(it.title);
          return (
            <article key={i} className="w-[268px] shrink-0 snap-start leading-tight">
              {it.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.image} alt="" loading="lazy" className="block h-[179px] w-full object-cover object-top" />
              ) : null}
              <h3 data-text="blocks" className="break-words pt-3.5 text-2xl text-foreground">
                {first} {second ? <span className="font-medium text-text-secondary">{second}</span> : null}
              </h3>
              {it.text ? <p data-text="blocks-details" className="pt-1.5 text-sm leading-[21px] text-text-secondary">{it.text}</p> : null}
              <MoreLink href={it.link} label={it.ctaLabel} />
            </article>
          );
        })}
      </div>
    </>
  );
}

function SplitStory({ props }) {
  if (!props.title && !props.text && !props.image) return null;
  const paragraphs = String(props.text || "").split(/\n+/).filter(Boolean);
  return (
    <>
      {props.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={props.image} alt="" loading="lazy" className="block h-[250px] w-full object-cover object-[50%_30%]" />
      ) : null}
      {props.title ? <Heading small className={props.image ? "pt-[22px]" : undefined}>{props.title}</Heading> : null}
      <div className="space-y-3 px-5 pt-2.5 text-[15px] leading-[23px]">
        {paragraphs.map((p, i) => (
          <p key={i} data-text="blocks-details" className={i ? "text-text-secondary" : "text-foreground"}>
            {p}
          </p>
        ))}
        {/* The dock is already the way to tickets. */}
        {props.ctaLabel && props.ctaUrl !== "#tickets" ? <MoreLink href={props.ctaUrl} label={props.ctaLabel} /> : null}
      </div>
    </>
  );
}

// Quotes set large on a flat band of the event's accent colour, with the speaker's portrait standing on its edge.
function QuoteBand({ props, event, theme }) {
  const items = listOf(props, (q) => q?.quote);
  if (!items.length) return null;
  const { accent, brand, bg } = theme.colors;
  const band = accent && accent !== brand ? bandTokens(accent, "", bg) : null;
  const speakers = new Map((event.guests || []).filter((g) => g?.image).map((g) => [g.name, g]));

  return (
    <div style={band || undefined} className={cn(band && "pt-8")}>
      {props.title ? <Heading small>{props.title}</Heading> : null}
      <div className={cn(STRIP, "scroll-px-5 gap-8 px-5 pt-[18px]")}>
        {items.map((q, i) => {
          const speaker = speakers.get(q.name);
          return (
            <figure key={i} className="flex w-[304px] max-w-[80vw] shrink-0 snap-start flex-col justify-between gap-5">
              <blockquote data-text="blocks" className="text-[26px] font-semibold leading-[34px] tracking-[-0.01em] text-foreground">
                “{String(q.quote).replace(/^["“]|["”]$/g, "")}”
              </blockquote>
              <figcaption className="flex items-end gap-3">
                {speaker ? (
                  <Portrait guest={speaker} display={event.guestsDisplay} className="h-[140px] w-[150px] shrink-0" />
                ) : q.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={q.avatarUrl} alt="" className="mb-5 size-12 rounded-full object-cover" />
                ) : null}
                <span data-text="blocks-details" className="min-w-0 pb-5 text-sm leading-5">
                  <span className="block font-bold text-foreground">{q.name}</span>
                  {q.role ? <span className="block text-text-secondary">{q.role}</span> : null}
                </span>
              </figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}

const RENDERERS = { showcase: ShowcaseRows, carousel: CarouselStrip, split: SplitStory, quotes: QuoteBand };

export function Infographic({ block, event, theme }) {
  const Renderer = RENDERERS[block.type];
  return Renderer ? <Renderer props={block.props || {}} event={event} theme={theme} /> : null;
}
