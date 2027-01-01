"use client";

import { ChevronDown } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@geiger/ui/accordion";
import { cn } from "@/lib/utils";
import { arrangeSchedule, splitLead } from "@/lib/events/phone_layout";
import { PHONE_COLLAPSE_AFTER, formatScheduleTime, sectionSettings } from "@/lib/events/schedule_items";
import { sessionsOf } from "@/lib/events/when";

import { ScheduleSlot } from "../../../page_blocks";
import { BODY_TYPE, Fold, Heading, Portrait, ShowMore } from "./kit";

function Lines({ lines }) {
  return lines.map((l) => (
    <span key={l} className="block">
      {l}
    </span>
  ));
}

function Faces({ session, display, className }) {
  return (
    <span className={cn("flex", className)}>
      {session.faces.map((g) => (
        <Portrait key={g.name} guest={g} display={display} className="h-full min-w-0 flex-1" />
      ))}
    </span>
  );
}

// Label and time above the names, the first sentence in the accent colour below them.
function Billing({ session, lead, size }) {
  return (
    <>
      <span data-text="schedule-details" className={cn(BODY_TYPE, "flex justify-between gap-3 text-[15px] font-semibold leading-5")}>
        <span>{session.label}</span>
        <span className="tabular-nums">{formatScheduleTime(session.slot.time, session.slot.clock)}</span>
      </span>
      <span data-text="schedule" className="block leading-[1.12]" style={{ fontSize: size }}>
        <Lines lines={session.lines} />
      </span>
      {lead ? (
        <span data-text="schedule-details" className={cn(BODY_TYPE, "block text-[15px] font-semibold leading-[22px] text-[var(--ev-accent)]")}>
          {lead}
        </span>
      ) : null}
    </>
  );
}

function LeadSession({ session, display }) {
  const { lead, rest } = splitLead(session.slot.description);
  return (
    <article className="pt-5">
      <Faces session={session} display={display} className="h-[200px] gap-1 border-b border-border" />
      <h3 className="space-y-2.5 px-5 pt-4 text-foreground">
        <Billing session={session} lead={lead} size="var(--sp-lead)" />
      </h3>
      {rest ? <p className="px-5 pt-2.5 text-[15px] leading-[23px] text-text-secondary"><span data-text="schedule-details" className="block">{rest}</span></p> : null}
    </article>
  );
}

// A session whose row opens to the rest of its description; one with nothing more to say is a plain row.
function Expandable({ rest, className, children }) {
  if (!rest) {
    return <h3 className={cn("border-t border-border text-foreground", className)}>{children}</h3>;
  }
  return (
    <Accordion type="single" collapsible>
      <AccordionItem value="more" className="border-b-0 border-t border-border">
        <AccordionTrigger
          className={cn("block rounded-none py-0 text-foreground [text-transform:inherit] hover:no-underline [&>svg]:hidden", className)}
          style={{ fontWeight: "inherit", fontSize: "inherit" }}
        >
          {children}
        </AccordionTrigger>
        <AccordionContent className="pb-4 pt-3 text-[15px] leading-[23px] text-text-secondary"><div data-text="schedule-details">{rest}</div></AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function SessionRow({ session, display }) {
  const { slot, faces } = session;
  if (slot.contentType === "html" || slot.contentType === "clip") {
    return (
      <div className="border-t border-border py-4">
        <ScheduleSlot slot={slot} />
      </div>
    );
  }

  const { lead, rest } = splitLead(slot.description);
  const paired = faces.length === 2;

  if (paired && session.label) {
    return (
      <Expandable rest={rest} className="pb-4">
        <Faces session={session} display={display} className="h-[156px] gap-1 border-b border-border pt-3" />
        <span className="block space-y-1.5 pt-3.5">
          <Billing session={session} lead={lead} size="var(--sp-h3)" />
        </span>
      </Expandable>
    );
  }

  return (
    <Expandable rest={rest}>
      <span className="flex items-end justify-between gap-2">
        <span className="min-w-0 flex-1 self-center py-3">
          <span data-text="schedule" className="block break-words leading-[1.15]" style={{ fontSize: "var(--sp-row)" }}>
            <Lines lines={session.lines} />
          </span>
          <span data-text="schedule-details" className={cn(BODY_TYPE, "mt-1 block text-sm font-normal leading-5 text-text-secondary")}>
            <span className="tabular-nums text-foreground">{formatScheduleTime(slot.time, slot.clock)}</span>
            {lead ? <span className="ml-2">{lead}</span> : null}
            {rest ? <ChevronDown aria-hidden className="ml-1 inline size-4 align-[-3px]" /> : null}
          </span>
        </span>
        {paired ? (
          <Faces session={session} display={display} className="h-[92px] w-[142px] shrink-0 gap-0.5 self-end" />
        ) : slot.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={slot.image} alt="" loading="lazy" className="my-3 h-[72px] w-24 shrink-0 self-start object-cover" />
        ) : null}
      </span>
    </Expandable>
  );
}

// `first` is how many sessions a phone shows before "Show more", 0 for all; left out, the schedule's own setting counts.
export function ScheduleSection({ event, title, note, first }) {
  const items = sessionsOf(event);
  if (!items.length) return null;

  const settings = sectionSettings(items);
  const { lead, after, groups } = arrangeSchedule(items, event.guests || [], settings.order);
  const display = event.guestsDisplay;
  const row = (s, i) => <SessionRow key={s.slot.id || `${s.title}-${i}`} session={s} display={display} />;
  const grouped = Boolean(groups[0]?.name);
  // The lead session counts towards the number the organiser picked.
  const chosen = first ?? settings.collapseAfter;
  const limit = first === 0 ? items.length : chosen ? Math.max(0, chosen - (lead ? 1 : 0)) : PHONE_COLLAPSE_AFTER;

  return (
    <>
      <Heading note={note}>{title}</Heading>
      {lead ? <LeadSession session={lead} display={display} /> : null}
      <div className="px-5 pt-6">
        {after.map(row)}
        {grouped
          ? groups.map((g, i) => (
              <Fold key={g.name} text="schedule" big open={i === 0} title={g.name} note={formatScheduleTime(g.start, items[0]?.clock)}>
                <div className="-mb-5">{g.items.map(row)}</div>
              </Fold>
            ))
          : (
            <ShowMore items={groups[0]?.items || []} limit={limit} noun="sessions">
              {row}
            </ShowMore>
          )}
        {settings.sectionNote.trim() ? (
          <p data-text="notes" className="border-t border-border pt-4 text-sm leading-[21px] text-text-secondary">{settings.sectionNote}</p>
        ) : null}
      </div>
    </>
  );
}
