"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@geiger/ui/accordion";
import { cn } from "@/lib/utils";
import { linkProps } from "@/lib/events/ctas";
import { guestCrop, guestCropStyle, resolveGuestDisplay } from "@/lib/events/guests";

import { SectionNoteBadge } from "../../section_note";

// A sideways strip that runs off the screen edge: no dots or arrows, the cut-off item says "swipe".
export const STRIP =
  "flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

// Body type inside a heading element, which would otherwise take the theme's heading font and case.
export const BODY_TYPE = "font-[family-name:var(--ev-font-body)] normal-case tracking-normal";

const FoldContext = createContext(null);

// A section that starts as only its heading. The rest stays in the page, so search engines still read it.
export function FoldedSection({ id, children }) {
  const [open, setOpen] = useState(false);
  // A link to the section opens it, or the visitor would land on a closed heading.
  useEffect(() => {
    const onClick = (e) => e.target.closest?.(`a[href="#${CSS.escape(id)}"]`) && setOpen(true);
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [id]);
  return (
    <FoldContext.Provider value={{ open, toggle: () => setOpen((now) => !now) }}>
      <div className={open ? undefined : "[&>*:not(:first-child)]:hidden"}>{children}</div>
    </FoldContext.Provider>
  );
}

export function Heading({ children, note, small, className }) {
  const fold = useContext(FoldContext);
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 leading-[1.12]", className)}>
      <h2
        className={cn("min-w-0 text-balance break-words text-foreground", fold && "flex-1")}
        style={{ fontSize: small ? "var(--sp-h3)" : "var(--sp-h2)" }}
      >
        {fold ? (
          <button
            type="button"
            aria-expanded={fold.open}
            onClick={fold.toggle}
            className="flex min-h-11 w-full items-center justify-between gap-3 text-left leading-[1.12] [text-transform:inherit]"
            style={{ font: "inherit", letterSpacing: "inherit" }}
          >
            <span className="min-w-0">{children}</span>
            <ChevronDown aria-hidden className={cn("size-6 shrink-0 text-text-secondary transition-transform", fold.open && "rotate-180")} />
          </button>
        ) : (
          children
        )}
      </h2>
      <SectionNoteBadge text={note} />
    </div>
  );
}

// One collapsible row. `big` keeps the theme's heading type, otherwise the row reads as body text. `text` and `body` are the names their sizes go by.
export function Fold({ title, note, text = "rows", body = `${text}-details`, open = false, big = false, className, children }) {
  return (
    <Accordion type="single" collapsible defaultValue={open ? "fold" : undefined}>
      <AccordionItem value="fold" className={cn("border-b-0 border-t border-border", className)}>
        <AccordionTrigger
          className={cn(
            "items-center gap-3 rounded-none py-3 text-foreground hover:no-underline [&>svg]:size-5 [&>svg]:translate-y-0",
            // Browsers reset letter case inside buttons, so the heading's case is passed on by hand.
            big ? "min-h-[68px] text-2xl leading-tight [text-transform:inherit]" : cn(BODY_TYPE, "min-h-[60px] text-base font-semibold leading-snug"),
          )}
          style={big ? { fontWeight: "inherit" } : undefined}
        >
          <span data-text={text} className="min-w-0 flex-1">{title}</span>
          {note ? (
            <span className={cn(BODY_TYPE, "shrink-0 text-[15px] font-normal tabular-nums text-text-secondary")}>
              {note}
            </span>
          ) : null}
        </AccordionTrigger>
        <AccordionContent className="pb-5 text-[15px] leading-[23px] text-text-secondary">
          {big ? children : <div data-text={body}>{children}</div>}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

// The first few of a long list, then one tap for the rest.
export function ShowMore({ items, limit, noun = "", children }) {
  const [open, setOpen] = useState(false);
  const hidden = items.length - limit;
  // One leftover isn't worth a button.
  const all = open || hidden <= 1;
  return (
    <>
      {(all ? items : items.slice(0, limit)).map(children)}
      {all ? null : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[52px] w-full items-center gap-1.5 text-left text-base font-semibold text-foreground"
        >
          Show {hidden} more{noun ? ` ${noun}` : ""}
          <ChevronDown aria-hidden className="size-5 text-text-secondary" />
        </button>
      )}
    </>
  );
}

export function LinkRow({ href, onClick, children }) {
  const Tag = href ? "a" : "button";
  return (
    <Tag
      {...(href ? linkProps(href) : { type: "button", onClick })}
      className="flex min-h-14 w-full items-center justify-between gap-3 border-t border-border py-3 text-left text-base font-semibold text-foreground"
    >
      <span data-text="rows" className="min-w-0">{children}</span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-text-secondary" />
    </Tag>
  );
}

// A guest's photo standing on the rule below it, using the crop the organiser set.
export function Portrait({ guest, display, className, style }) {
  const crop = guestCrop(guest, resolveGuestDisplay(display));
  return (
    <span className={cn("block overflow-hidden", className)} style={style}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={guest.image}
        alt={guest.name}
        loading="lazy"
        className="block h-full w-full object-cover"
        style={guestCropStyle(crop)}
      />
    </span>
  );
}
