"use client";

import { useState } from "react";
import { X } from "lucide-react";

import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@geiger/ui/sheet";
import { cn } from "@/lib/utils";
import { isHtmlBio, resolveGuestDisplay } from "@/lib/events/guests";
import { arrangeSchedule, isCondensed } from "@/lib/events/phone_layout";
import { themeChromeStyle } from "@/lib/events/theme";

import { initials } from "../../../sample_data";
import { Heading, Portrait, STRIP } from "./kit";

const COLUMNS = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" };
const FRAMES = {
  square: "aspect-square border-b border-border",
  tall: "aspect-[4/5] border-b border-border",
  round: "aspect-square rounded-full border border-border",
};

const commas = (text) => String(text || "").split(" · ").join(", ");

function GuestSheet({ guest, billed, theme, themed, showBio, onClose }) {
  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      {/* The sheet is drawn outside the page, so it carries the event's theme with it. */}
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className={cn("max-h-[88svh] gap-0 overflow-y-auto border-t-0 bg-surface-subtle pb-7", themed && "ev-themed")}
        style={themed ? themeChromeStyle(theme) : undefined}
      >
        <SheetClose
          aria-label="Close"
          className="absolute right-2 top-2 z-10 flex size-11 items-center justify-center text-foreground"
        >
          <X className="size-6" />
        </SheetClose>
        {guest.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={guest.image}
            alt={guest.name}
            className="block h-[260px] w-full shrink-0 border-b border-border object-contain object-bottom pt-4"
          />
        ) : null}
        <div className={cn("space-y-2.5 px-5 leading-[1.12]", guest.image ? "pt-5" : "pr-14 pt-6")}>
          <SheetTitle className="text-[32px] text-foreground">{guest.name}</SheetTitle>
          {guest.role ? (
            <p className={cn("text-[15px] font-semibold leading-[22px]", billed ? "text-[var(--ev-accent)]" : "text-foreground")}>
              {commas(guest.role)}
            </p>
          ) : null}
          {guest.company ? <p className="text-base leading-6 text-foreground">{commas(guest.company)}</p> : null}
          {showBio && isHtmlBio(guest) ? (
            // Organiser-authored markup, same trust model as the guest cards.
            <div className="ev-raw-html" dangerouslySetInnerHTML={{ __html: guest.bioHtml }} />
          ) : (
            <SheetDescription className="whitespace-pre-line text-[15px] leading-[23px] text-text-secondary">
              {showBio ? guest.bio : ""}
            </SheetDescription>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// Every guest on one screen or two: faces edge to edge, the story one tap away.
export function GuestsSection({ ctx, title, note }) {
  const { event, theme, themed } = ctx;
  const [open, setOpen] = useState(null);
  const guests = (Array.isArray(event.guests) ? event.guests : []).filter((g) => g?.name || g?.image);
  if (!guests.length) return null;

  const { guests: view = "grid", guestPhotos: shape = "square", guestBios } = ctx.phone;
  const display = resolveGuestDisplay(event.guestsDisplay);
  // Four across needs a narrow heading font, or long surnames break mid-word.
  const columns = guests.length <= 4 ? 2 : guests.length > 12 && isCondensed(theme) ? 4 : 3;
  const { lead, groups } = arrangeSchedule(event.schedule, guests);
  const billed = new Set(
    [lead, ...groups.flatMap((g) => g.items)].filter((s) => s?.label).flatMap((s) => s.faces.map((g) => g.name)),
  );

  const round = shape === "round";
  const { list, item, face, words } = {
    grid: { list: cn("grid gap-x-px gap-y-[18px]", COLUMNS[columns]), item: "min-w-0", face: round && "mx-3", words: (i) => cn("block pr-1 pt-2", round ? "px-2 text-center" : i % columns === 0 ? "pl-3" : "pl-2") },
    swipe: { list: cn(STRIP, "gap-3 px-5 scroll-px-5"), item: "w-[58vw] max-w-[260px] shrink-0 snap-start", words: () => cn("block pt-2.5", round && "text-center") },
    list: { list: "px-5", item: "border-t border-border last:border-b [&>button]:flex [&>button]:items-center [&>button]:gap-4 [&>button]:py-3", face: "w-16 shrink-0", words: () => "block min-w-0 flex-1" },
  }[view];
  const frame = cn(FRAMES[shape], view !== "grid" && !round && "rounded-lg border", face);

  return (
    <>
      <Heading note={note}>{title}</Heading>
      <ul className={cn("pt-4", list)}>
        {guests.map((g, i) => (
          <li key={g.id || i} className={item}>
            <button type="button" onClick={() => setOpen(g)} className="block w-full text-left">
              {g.image ? (
                <Portrait
                  guest={g}
                  display={event.guestsDisplay}
                  className={cn(frame, display.imageFit === "contain" && "bg-white p-2 [&_img]:object-contain")}
                />
              ) : (
                <span className={cn("flex items-center justify-center bg-surface-subtle text-xl font-medium text-text-secondary", frame)}>
                  {initials(g.name || "?")}
                </span>
              )}
              <span className={words(i)}>
                <span
                  data-text="guests"
                  className="block break-words text-[13px] leading-4 text-foreground"
                  style={{
                    fontFamily: "var(--ev-font-heading, inherit)",
                    fontWeight: "var(--ev-heading-weight, 700)",
                    textTransform: "var(--ev-heading-case, none)",
                  }}
                >
                  {g.name}
                </span>
                {g.company ? (
                  <span data-text="guests-details" className="block truncate pt-[3px] text-[13px] leading-[17px] tabular-nums text-text-secondary">
                    {String(g.company).split(" · ")[0]}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open ? (
        <GuestSheet
          guest={open}
          billed={billed.has(open.name)}
          theme={theme}
          themed={themed}
          showBio={guestBios ?? display.showBio}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
