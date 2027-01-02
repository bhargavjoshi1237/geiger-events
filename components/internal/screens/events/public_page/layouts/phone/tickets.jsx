"use client";

import { useEffect, useMemo, useState } from "react";

import { Button } from "@geiger/ui/button";
import { RadioGroup, RadioGroupItem } from "@geiger/ui/radio-group";
import { cn } from "@/lib/utils";
import { activeCtas } from "@/lib/events/ctas";
import { expressClicks } from "@/lib/events/express_checkout";
import { splitDash } from "@/lib/events/phone_layout";
import { eventCountdown } from "@/lib/events/schedule";
import { pageText } from "@/lib/events/page_text";
import { ticketSelectionActive } from "@/lib/events/ticket_selection";
import { pageLocale, readsEnglish } from "@/lib/events/when";
import { sectionTitle } from "@/lib/events/section_titles";
import { buildEventICS, downloadICS, eventCalendarEntry } from "@/lib/portal/calendar";
import { aspectRatio } from "@/lib/seating/geometry";
import { ticketsBySection } from "@/lib/seating/price_tiers";
import { getEventSeatPlan } from "@/lib/supabase/seating";

import { groupTickets } from "../../tickets";
import { AccessCodeField, EventTerms, GuestListLine } from "../../sidebar_cards";
import { TicketBadge } from "../../ticket_badge";
import { priceLabel } from "../shared";
import { Heading, LinkRow } from "./kit";

const shortName = (ticket) => {
  const [a, b] = splitDash(ticket.name);
  return b || a;
};

const isPaused = (t) => t.releaseState?.hasReleases && (t.releaseState.remaining || 0) <= 0;

function ticketsLeft(t) {
  const tier = Number(t.qty) > 0 ? Math.max(0, Number(t.qty) - (Number(t.sold) || 0)) : Infinity;
  const released = t.releaseState?.hasReleases ? Number(t.releaseState.remaining ?? Infinity) : Infinity;
  return Math.min(tier, released);
}

function priceOf(ticket, { money, event }) {
  if (isPaused(ticket)) return "Paused";
  if (ticket.soldOut) return pageText(event, "Sold out");
  return ticket.price === 0 ? pageText(event, "Free") : money(ticket.price);
}

// The size of the drawing: every block's corners after rotation, plus the field.
function planBox(rects) {
  const xs = [];
  const ys = [];
  for (const { cx, cy, w, h, r } of rects) {
    const a = (r * Math.PI) / 180;
    const hw = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2;
    const hh = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
    xs.push(cx - hw, cx + hw);
    ys.push(cy - hh, cy + hh);
  }
  const x = Math.min(...xs) - 1;
  const y = Math.min(...ys) - 1;
  return { x, y, w: Math.max(...xs) + 1 - x, h: Math.max(...ys) + 1 - y };
}

function toRect(item, ar) {
  const w = Number(item.width) * ar;
  const h = Number(item.height);
  return { w, h, cx: Number(item.x) * ar + w / 2, cy: Number(item.y) + h / 2, r: Number(item.rotation) || 0 };
}

function FieldShape({ field, rect }) {
  const line = { fill: "none", stroke: "var(--foreground)", strokeWidth: 0.7 };
  if (field.shape === "ring") {
    const r = Math.min(rect.w, rect.h) / 2;
    const points = Array.from({ length: 8 }, (_, i) => {
      const a = ((i + 0.5) * Math.PI) / 4;
      return `${(rect.cx + r * Math.cos(a)).toFixed(2)},${(rect.cy + r * Math.sin(a)).toFixed(2)}`;
    }).join(" ");
    return <polygon points={points} {...line} />;
  }
  return (
    <rect
      x={rect.cx - rect.w / 2}
      y={rect.cy - rect.h / 2}
      width={rect.w}
      height={rect.h}
      transform={`rotate(${rect.r} ${rect.cx} ${rect.cy})`}
      {...line}
    />
  );
}

// The venue as plain blocks, with the picked ticket's blocks lit. The rows below are the accessible way to choose.
function ArenaPlan({ event, tickets, active, onPick, caption }) {
  const [plan, setPlan] = useState(null);
  const seatMapId = event.seating?.seatMapId;

  useEffect(() => {
    if (!seatMapId) return undefined;
    let alive = true;
    getEventSeatPlan(event.id).then((p) => alive && setPlan(p));
    return () => {
      alive = false;
    };
  }, [event.id, seatMapId]);

  const drawing = useMemo(() => {
    if (!plan?.sections.length) return null;
    const ar = aspectRatio(plan.aspect);
    const sold = ticketsBySection({ sections: plan.sections, seating: event.seating, paint: plan.paint || [] });
    const listed = new Set(tickets.map((t) => String(t.id)));
    const levels = (groupTickets(event, tickets)?.sections || []).map((g) => new Set(g.items.map((t) => String(t.id))));
    const blocks = plan.sections.map((s) => {
      const ticketIds = (sold.get(s.id) || []).filter((id) => listed.has(id));
      const level = levels.findIndex((ids) => ids.has(ticketIds[0]));
      return { id: s.id, ticketIds, rect: toRect(s, ar), shade: 34 - Math.min(2, level < 0 ? 1 : level) * 9 };
    });
    const field = plan.field && plan.field.shape !== "none" ? toRect(plan.field, ar) : null;
    return { blocks, field, box: planBox([...blocks.map((b) => b.rect), ...(field ? [field] : [])]) };
  }, [plan, event, tickets]);

  if (!drawing) return null;
  const { blocks, field, box } = drawing;

  return (
    <figure className="px-5 pt-5">
      <svg
        role="img"
        aria-label="Seating plan with your ticket's area highlighted"
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        className="block max-h-[320px] w-full"
      >
        {blocks.map(({ id, ticketIds, rect, shade }) => (
          <rect
            key={id}
            x={rect.cx - rect.w / 2}
            y={rect.cy - rect.h / 2}
            width={rect.w}
            height={rect.h}
            transform={`rotate(${rect.r} ${rect.cx} ${rect.cy})`}
            onClick={ticketIds.length ? () => onPick(ticketIds[0]) : undefined}
            style={{
              fill:
                active && ticketIds.includes(String(active))
                  ? "var(--primary)"
                  : `color-mix(in srgb, var(--foreground) ${shade}%, var(--background))`,
              transition: "fill 150ms",
            }}
          />
        ))}
        {field ? <FieldShape field={plan.field} rect={field} /> : null}
      </svg>
      <figcaption data-text="tickets-details" className="pt-3.5 text-sm leading-5 text-text-secondary">{caption}</figcaption>
    </figure>
  );
}

function TicketRow({ event, ticket, index, active, price, showRemaining, board, card }) {
  const [first, second] = splitDash(ticket.name);
  const left = ticketsLeft(ticket);
  const small = [
    second ? first : "",
    showRemaining && !ticket.soldOut && Number.isFinite(left) ? `${left.toLocaleString("en-US")} left` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <label
      data-card={card || undefined}
      className={cn(
        "block",
        card ? cn("mx-5 mb-3 rounded-xl border px-4", active ? "border-foreground" : "border-border") : "px-5",
        active && "bg-surface-subtle",
        (ticket.soldOut || ticket.saleNote) && "opacity-70",
        board && "border-t border-border py-2",
      )}
    >
      <span className="flex min-h-[60px] items-center gap-3 py-2">
        <RadioGroupItem
          value={String(index)}
          className="size-[22px] border-2 border-text-secondary bg-transparent data-[state=checked]:border-[7px] data-[state=checked]:border-foreground [&_svg]:hidden"
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span data-text="tickets" className="min-w-0 text-base font-semibold leading-[22px] text-foreground">{second || first}</span>
            <TicketBadge ticket={ticket} />
          </span>
          {board ? (
            <span data-text="prices" className="block text-[30px] font-bold leading-10 tabular-nums text-foreground">{price}</span>
          ) : null}
          {small ? <span data-text="tickets-details" className="block text-sm leading-[19px] text-text-secondary">{small}</span> : null}
          {ticket.saleNote || ticket.releaseNote ? (
            <span data-text="tickets-details" className="block text-sm leading-[19px] text-text-secondary">{pageText(event, ticket.saleNote || ticket.releaseNote)}</span>
          ) : null}
        </span>
        {board ? null : (
          <span data-text="prices" className="shrink-0 text-[17px] font-semibold tabular-nums text-foreground">{price}</span>
        )}
      </span>
      {(active || card) && ticket.note ? (
        <span className="block pb-4 pl-[34px] text-sm leading-[21px] text-text-secondary"><span data-text="tickets-details" className="block">{ticket.note}</span></span>
      ) : null}
    </label>
  );
}

const nounOf = ({ event, cta }) => (event.seating?.seatMapId ? "seats" : cta.rsvp ? "places" : "tickets");

// `view`: rows, prices (set large, for comparing them down the page), or cards with every ticket's own note open.
export function TicketsSection({ ctx, title, note, picked, onPick, view = "rows" }) {
  const { event, cta } = ctx;
  const { tickets, selected, soldOut, showRemaining, money, accessCode, onCheckout, express } = cta;
  const groups = groupTickets(event, tickets);
  const selection = ticketSelectionActive(event);
  const chosen = picked ? tickets[selected] : null;
  const going = Number(cta.soldCount) || 0;
  const noun = nounOf(ctx);
  const calendarEntry = eventCalendarEntry(event);
  const chosenLeft = chosen ? ticketsLeft(chosen) : Infinity;
  const caption = chosen
    ? `Highlighted: ${shortName(chosen)}${showRemaining && Number.isFinite(chosenLeft) ? `, ${chosenLeft.toLocaleString("en-US")} ${noun} left` : ""}`
    : "Pick a ticket to see where it sits";

  const row = (t) => {
    const index = tickets.indexOf(t);
    return (
      <TicketRow
        key={t.id || t.bundleId || t.name}
        event={event}
        ticket={t}
        index={index}
        active={picked && index === selected}
        price={priceOf(t, { money, event })}
        showRemaining={showRemaining}
        board={view === "prices"}
        card={view === "cards"}
      />
    );
  };

  const footnotes = selection
    ? [selection.mode !== "price" && selection.autoAssignNote, soldOut && selection.soldOutNote]
        .map((t) => String(t || "").trim())
        .filter(Boolean)
    : [];
  // Section links repeat the bar at the top, so only links that lead somewhere else are listed.
  const links = activeCtas(event).filter((c) => !c.href.startsWith("#"));

  return (
    <>
      <Heading note={note}>{title}</Heading>
      <div className="px-5 pt-2.5">
      <p data-text="tickets-details" className="text-base leading-6 text-text-secondary">
        {showRemaining && Number.isFinite(cta.eventRemaining) ? (
          <span className="text-foreground">
            {readsEnglish(event) && event.capacity > 0
              ? `${cta.eventRemaining.toLocaleString("en-US")} of ${Number(event.capacity).toLocaleString("en-US")} ${noun} left.`
              : pageText(event, cta.rsvp ? "{n} places left" : "{n} tickets remaining", { n: cta.eventRemaining.toLocaleString(pageLocale(event)) })}{" "}
          </span>
        ) : null}
        {going > 0 && !cta.rsvp ? `${pageText(event, "{n} going", { n: going.toLocaleString(pageLocale(event)) })}.` : null}
      </p>
      </div>
      {cta.rsvp ? <div className="px-5 pt-4 empty:hidden"><GuestListLine event={event} /></div> : null}

      <ArenaPlan
        event={event}
        tickets={tickets}
        active={chosen?.id || null}
        onPick={(id) => {
          const index = tickets.findIndex((t) => String(t.id) === id);
          if (index >= 0) onPick(index);
        }}
        caption={caption}
      />

      <div className="px-5 pt-4 empty:hidden">
        <AccessCodeField event={event} {...accessCode} />
      </div>
      <RadioGroup
        aria-label={title}
        value={picked ? String(selected) : ""}
        onValueChange={(v) => onPick(Number(v))}
        className="block gap-0 pt-2"
      >
        {groups
          ? groups.sections.map((g) => (
              <div key={g.tierId} className="pt-5">
                <p className="px-5 pb-1 text-[15px] font-semibold leading-5 text-text-secondary">
                  <span data-text="tickets-details" className="block">{splitDash(g.name).filter(Boolean).join(", ")}</span>
                </p>
                {g.items.map(row)}
              </div>
            ))
          : tickets.map(row)}
        {groups?.ungrouped.length ? <div className="pt-5">{groups.ungrouped.map(row)}</div> : null}
      </RadioGroup>

      <div className="space-y-4 px-5 pt-5">
        {selection && selection.mode === "both" && !soldOut ? (
          <Button
            variant="outline"
            className="h-12 w-full border-border bg-transparent text-foreground hover:bg-surface-active"
            onClick={() => onCheckout("price")}
          >
            {selection.priceLabel || "Selection By Price"}
          </Button>
        ) : null}
        {express && express.placement !== "replace" && !soldOut ? (
          <Button
            variant="outline"
            className="h-12 w-full border-border bg-transparent text-foreground hover:bg-surface-active"
            onClick={() => onCheckout("express")}
          >
            {express.buttonLabel || "Express Checkout"}, {expressClicks(event)} Clicks
          </Button>
        ) : null}
        {footnotes.map((t) => (
          <p key={t} data-text="notes" className="text-sm leading-[21px] text-text-secondary">
            {t}
          </p>
        ))}
        <div data-closing className="border-b border-border">
          {links.map((c) => (
            <LinkRow key={c.id} href={c.href}>
              {c.label}
            </LinkRow>
          ))}
          {buildEventICS(calendarEntry) ? (
            <div data-part="calendar"><LinkRow onClick={() => downloadICS(calendarEntry)}>{sectionTitle(event, "calendar")}</LinkRow></div>
          ) : null}
        </div>
        <EventTerms event={event} className="border-t-0 pt-0 text-sm" />
      </div>
    </>
  );
}

// The one buy button on the page. It leads to the tickets first, then straight to checkout once one is picked.
// `top` puts it under the title, where it stays at the top of the screen while the page scrolls.
export function Dock({ ctx, picked, top: atTop }) {
  const { event, cta, accent, now } = ctx;
  const { tickets, selected, soldOut, blocked, onCheckout, money, primaryBtnStyle, ctaHover } = cta;
  const current = tickets[selected] || null;
  const chosen = picked ? current : null;
  const selection = ticketSelectionActive(event);
  const gated = cta.accessCode.gatedIds.size > 0;
  const past = now && eventCountdown(event, now)?.tone === "past";

  let top = priceLabel(cta, event);
  let bottom = "";
  if (!tickets.length) top = gated ? "By access code" : "Not on sale yet";
  else if (chosen) {
    top = priceOf(chosen, { money, event });
    bottom = shortName(chosen);
  } else if (past) bottom = pageText(event, "Past event");
  else if (cta.showRemaining && Number.isFinite(cta.eventRemaining)) {
    bottom = readsEnglish(event) ? `${cta.eventRemaining.toLocaleString("en-US")} ${nounOf(ctx)} left` : cta.remainingLine;
  }

  const label = (cta.rsvpFull ? "" : ctx.phone.buyLabel?.trim()) || cta.buyLabel;
  // One flat colour: the two-tone button fill reads as decoration at this size.
  const fill = primaryBtnStyle?.backgroundImage
    ? { ...primaryBtnStyle, backgroundImage: "none", backgroundColor: accent.color }
    : primaryBtnStyle;

  const act = () => {
    if (soldOut) {
      onCheckout(null);
      return;
    }
    const box = document.getElementById("tickets")?.getBoundingClientRect();
    const onScreen = box && box.top < window.innerHeight / 2 && box.bottom > window.innerHeight / 2;
    if (current && (chosen || tickets.length === 1 || onScreen)) {
      onCheckout(selection && selection.mode !== "price" ? "seats" : null);
      return;
    }
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("tickets")?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  };

  return (
    <div
      data-phone-dock={atTop ? undefined : ""}
      className={cn(
        "border-border bg-surface-subtle",
        atTop
          ? "sticky top-[calc(var(--ev-chrome-h,0px)+var(--sp-above-dock,0px))] z-30 mt-7 border-y"
          : "fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)]",
      )}
    >
      <div className="flex h-[75px] items-center justify-between gap-4 pl-5 pr-3">
        <div className="min-w-0">
          <p data-text="buy-bar" className="truncate text-lg font-semibold leading-6 tabular-nums text-foreground">{top}</p>
          {bottom ? <p data-text="buy-bar" className="truncate text-sm leading-[19px] text-text-secondary">{bottom}</p> : null}
        </div>
        {tickets.length || gated ? (
          <Button
            style={blocked ? undefined : fill}
            disabled={blocked}
            onClick={act}
            className={cn(
              "h-[52px] max-w-[62vw] shrink-0 px-5 text-sm font-bold disabled:opacity-60",
              blocked || !ctaHover ? "hover:opacity-90" : ctaHover,
            )}
          >
            <span data-text="buy-button" className="truncate">{soldOut ? cta.soldOutAction : !tickets.length ? "Enter Code" : label}</span>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
