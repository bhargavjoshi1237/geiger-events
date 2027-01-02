"use client";

import {
  Accessibility,
  Armchair,
  CalendarCheck,
  Check,
  ChevronRight,
  ClipboardList,
  Clock,
  Gauge,
  KeyRound,
  Languages,
  Loader2,
  Share2,
  ShieldCheck,
  Smartphone,
  Ticket,
  Zap,
} from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { cn } from "@/lib/utils";
import { accessCodesEnabled } from "@/lib/events/access_codes";
import { eventMoney } from "@/lib/events/money";
import { sharePage } from "@/lib/events/share";
import { buildEventICS, downloadICS, eventCalendarEntry } from "@/lib/portal/calendar";
import { ticketSelectionActive } from "@/lib/events/ticket_selection";
import { activeCtas, ctaIsExternal } from "@/lib/events/ctas";
import { expressClicks } from "@/lib/events/express_checkout";
import { eventCountdown } from "@/lib/events/schedule";
import { pageText } from "@/lib/events/page_text";
import { GUIDELINE_CATEGORY_MAP } from "@/components/internal/screens/registrations/constants";

import { VisitorTime } from "./hero";
import { MONTHS, tierAccentDot } from "./constants";
import { SectionNoteBadge } from "./section_note";
import { TicketBadge } from "./ticket_badge";
import { sectionTitle } from "@/lib/events/section_titles";
import { eventDate, eventTime, eventWhen, pageLocale } from "@/lib/events/when";

const SELECTION_FEATURES = {
  plan: { icon: Armchair, label: "Selection based on plan" },
  insurance: { icon: ShieldCheck, label: "Cancellation insurance" },
  digital: { icon: Smartphone, label: "Digital ticket" },
};

// The organiser's own buttons under the buy button; renders nothing when there are none.
export function ExtraButtons({ event, primaryBtnStyle, ctaHover }) {
  const list = activeCtas(event);
  if (!list.length) return null;
  return (
    <div className="space-y-2">
      {list.map((cta) => {
        const external = ctaIsExternal(cta.href);
        return (
          <Button
            key={cta.id}
            asChild
            variant={cta.style === "ghost" ? "ghost" : "outline"}
            style={cta.style === "primary" ? primaryBtnStyle : undefined}
            className={cn(
              "w-full",
              cta.style === "primary"
                ? ctaHover || "hover:opacity-90"
                : "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground",
              cta.style === "ghost" && "border-0",
            )}
          >
            <a
              href={cta.href}
              target={external ? "_blank" : undefined}
              rel={external ? "noopener noreferrer" : undefined}
            >
              <span className="min-w-0 truncate">{cta.label}</span>
            </a>
          </Button>
        );
      })}
    </div>
  );
}

// The box that reveals code-only tickets; renders nothing when the event has none.
export function AccessCodeField({ event, gatedIds, codeInput, setCodeInput, codeBusy, applyAccessCode }) {
  if (!accessCodesEnabled(event) || !gatedIds.size) return null;
  return (
    <div className="flex items-center gap-2 pb-1">
      <Input
        value={codeInput}
        onChange={(e) => setCodeInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            applyAccessCode();
          }
        }}
        placeholder={event.accessCodeSettings?.promptText || pageText(event, "Have an access code?")}
        aria-label="Access code"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={codeBusy || !codeInput.trim()}
        onClick={applyAccessCode}
        className="h-auto shrink-0 self-stretch border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
      >
        {codeBusy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <KeyRound className="h-4 w-4" /> Unlock
          </>
        )}
      </Button>
    </div>
  );
}

function TicketOption({ ticket, index, selected, setSelected, accent, money, t }) {
  const isActive = selected === index;
  const releaseNote = ticket.releaseNote || "";
  const releaseSoldOut =
    ticket.releaseState?.hasReleases && (ticket.releaseState.remaining || 0) <= 0;
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={() => setSelected(index)}
      style={isActive ? { borderColor: accent.color } : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors",
        isActive
          ? "bg-surface-card"
          : "border-border bg-transparent hover:bg-surface-card",
        (ticket.soldOut || ticket.saleNote) && "opacity-70",
      )}
    >
      <span
        style={
          isActive
            ? { backgroundColor: accent.color, borderColor: accent.color }
            : undefined
        }
        className={cn(
          "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
          isActive ? "" : "border-border-strong",
        )}
      >
        {isActive ? (
          <Check className="h-3 w-3" style={{ color: accent.text }} />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span data-text="tickets" className="min-w-0 text-sm font-medium text-foreground">{ticket.name}</span>
          <TicketBadge ticket={ticket} />
        </span>
        {ticket.note ? (
          <span data-text="tickets-details" className="block text-xs text-text-secondary">{ticket.note}</span>
        ) : null}
        {ticket.saleNote || releaseNote ? (
          <span data-text="tickets-details" className="mt-0.5 block text-[11px] font-medium text-text-tertiary">
            {t(ticket.saleNote || releaseNote)}
          </span>
        ) : null}
      </span>
      <span data-text="prices" className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
        {releaseSoldOut ? "Paused" : ticket.soldOut ? t("Sold Out") : ticket.price === 0 ? t("Free") : money(ticket.price)}
      </span>
    </button>
  );
}

function TicketList({ tickets, ticketGroups, selected, setSelected, accent, money, t }) {
  const option = (ticket) => (
    <TicketOption
      key={ticket.id || ticket.name}
      ticket={ticket}
      index={tickets.indexOf(ticket)}
      t={t}
      selected={selected}
      setSelected={setSelected}
      accent={accent}
      money={money}
    />
  );

  if (!ticketGroups) {
    return <div className="space-y-2">{tickets.map(option)}</div>;
  }

  return (
    <div className="space-y-4">
      {ticketGroups.sections.map((g) => (
        <div key={g.tierId} className="space-y-2">
          <p data-text="tickets-details" className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className={cn("h-2 w-2 rounded-full", tierAccentDot(g.color))} />
            {g.name}
          </p>
          {g.items.map(option)}
        </div>
      ))}
      {ticketGroups.ungrouped.length ? (
        <div className="space-y-2">{ticketGroups.ungrouped.map(option)}</div>
      ) : null}
    </div>
  );
}

// Who's going, when the organizer shows it. Only guests who agreed are named.
export function GuestListLine({ event }) {
  const list = event.guestList;
  if (!list || (!list.going && !list.maybe)) return null;
  const names = Array.isArray(list.names) ? list.names : [];
  const shown = names.slice(0, 6);
  const others = Math.max(0, list.going - shown.length);
  return (
    <div className="rounded-xl border border-border bg-surface-card px-3 py-2.5 text-sm">
      <p data-text="rows" className="font-medium text-foreground">
        {[pageText(event, "{n} going", { n: list.going }), list.maybe ? pageText(event, "{n} maybe", { n: list.maybe }) : ""].filter(Boolean).join(", ")}
      </p>
      {shown.length ? <p data-text="rows-details" className="mt-0.5 text-xs text-text-secondary">{shown.join(", ")}{others ? ` and ${others.toLocaleString("en-US")} more` : ""}</p> : null}
    </div>
  );
}

export function RegisterCard({
  event,
  now,
  accent,
  gatedIds,
  codeInput,
  setCodeInput,
  codeBusy,
  applyAccessCode,
  tickets,
  ticketGroups,
  selected,
  setSelected,
  soldOut,
  canWait = false,
  remaining,
  remainingLine = "",
  showRemaining,
  primaryBtnStyle,
  ctaHover,
  note,
  onCheckout,
  express = null,
  rsvp = false,
  buyLabel,
  closedText,
}) {
  const t = (text, vars) => pageText(event, text, vars);
  const [, m, d] = String(event.date || "").split("-").map(Number);
  const startLine = [eventWhen(event).weekday, eventTime(event, { zone: true })].filter(Boolean).join(" · ");
  const countdown = now ? eventCountdown(event, now) : null;
  const countdownUrgent =
    countdown?.tone === "live" || countdown?.tone === "soon";
  const countdownStyle = countdownUrgent
    ? {
        backgroundColor: `color-mix(in srgb, ${accent.color} 16%, transparent)`,
        borderColor: `color-mix(in srgb, ${accent.color} 32%, transparent)`,
        color: accent.color,
      }
    : undefined;

  const current = tickets[selected] || null;
  const calendarEntry = eventCalendarEntry(event);

  const selection = ticketSelectionActive(event);
  const featureChips = selection
    ? (Array.isArray(selection.features) ? selection.features : [])
        .map((id) => SELECTION_FEATURES[id])
        .filter(Boolean)
    : [];
  const footnotes = selection
    ? [
        selection.mode !== "price" && selection.autoAssignNote.trim()
          ? selection.autoAssignNote.trim()
          : null,
        soldOut && selection.soldOutNote.trim()
          ? selection.soldOutNote.trim()
          : null,
      ].filter(Boolean)
    : [];

  return (
    <div data-card className="overflow-hidden rounded-2xl border border-border bg-surface-subtle">
      <div className="flex items-center gap-3 border-b border-border p-4">
        <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-surface-card">
          <span className="text-[10px] font-semibold text-muted-foreground">
            {MONTHS[m - 1] || t("Date")}
          </span>
          <span className="text-lg font-bold leading-none text-foreground">{d || "–"}</span>
        </div>
        <div className="min-w-0">
          <p data-text="facts" className="text-sm font-semibold text-foreground">
            {eventDate(event) || t("Date to be announced")}
          </p>
          <p data-text="facts-details" className="text-xs text-text-secondary">{startLine}</p>
          <VisitorTime event={event} text="facts-details" className="block text-xs text-text-tertiary" />
        </div>
        {countdown ? (
          <span
            data-part="countdown"
            data-text="facts-details"
            style={countdownStyle}
            className={cn(
              "ml-auto flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium",
              !countdownUrgent &&
                (countdown.tone === "past"
                  ? "border-border bg-surface-card text-text-tertiary"
                  : "border-border bg-surface-card text-text-secondary"),
            )}
          >
            <Clock className="h-3 w-3" />
            {t(countdown.label, { n: countdown.n })}
          </span>
        ) : null}
      </div>

      <div className="space-y-2 p-4">
        <p data-text="cards" className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-text-secondary">
          {sectionTitle(event, "register")}
          <SectionNoteBadge text={note} />
        </p>
        <AccessCodeField
          event={event}
          gatedIds={gatedIds}
          codeInput={codeInput}
          setCodeInput={setCodeInput}
          codeBusy={codeBusy}
          applyAccessCode={applyAccessCode}
        />
        {rsvp ? <GuestListLine event={event} /> : null}
        <TicketList
          tickets={tickets}
          ticketGroups={ticketGroups}
          selected={selected}
          setSelected={setSelected}
          accent={accent}
          money={eventMoney(event)}
          t={t}
        />
      </div>

      <div className="space-y-3 border-t border-border p-4">
        {selection && !canWait ? (
          <div className="space-y-2">
            {selection.mode !== "price" ? (
              <Button
                data-text="buy-button"
                style={soldOut ? undefined : primaryBtnStyle}
                disabled={soldOut}
                className={cn(
                  "w-full disabled:opacity-60",
                  soldOut || !ctaHover ? "hover:opacity-90" : ctaHover,
                )}
                onClick={() => onCheckout("seats")}
              >
                <Armchair className="h-4 w-4 shrink-0" />
                <span className="min-w-0 truncate">
                  {selection.seatsLabel || "Seat Selection Via The Seating Plan"}
                </span>
              </Button>
            ) : null}
            {selection.mode !== "seats" ? (
              <Button
                data-text="buy-button"
                variant="outline"
                disabled={soldOut}
                className="w-full border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground disabled:opacity-60"
                onClick={() => onCheckout("price")}
              >
                <Ticket className="h-4 w-4 shrink-0" />
                <span className="min-w-0 truncate">
                  {selection.priceLabel || "Selection By Price"}
                </span>
              </Button>
            ) : null}
          </div>
        ) : (
          <Button
            data-text="buy-button"
            style={(soldOut && !canWait) || !current ? undefined : primaryBtnStyle}
            disabled={(soldOut && !canWait) || !current}
            className={cn(
              "w-full disabled:opacity-60",
              (soldOut && !canWait) || !ctaHover ? "hover:opacity-90" : ctaHover,
            )}
            onClick={() => onCheckout(null)}
          >
            {!current ? (
              gatedIds.size ? "Enter Your Access Code" : "Tickets Aren't On Sale Yet"
            ) : canWait ? (
              t("Join Waitlist")
            ) : soldOut ? (
              closedText
            ) : (
              <>
                {buyLabel}
                <ChevronRight className="h-4 w-4" />
              </>
            )}
          </Button>
        )}

        {express && express.placement !== "replace" && !soldOut ? (
          <Button
            data-text="buy-button"
            variant="outline"
            className="w-full border-border bg-transparent text-foreground hover:bg-surface-active"
            onClick={() => onCheckout("express")}
          >
            <Zap className="h-4 w-4 shrink-0" style={{ color: accent.color }} />
            <span className="min-w-0 truncate">{express.buttonLabel || "Express Checkout"}</span>
            <span className="ml-auto shrink-0 rounded-full border border-border px-1.5 py-px text-[10px] font-medium text-text-tertiary">
              {expressClicks(event)} Clicks
            </span>
          </Button>
        ) : null}

        <ExtraButtons event={event} primaryBtnStyle={primaryBtnStyle} ctaHover={ctaHover} />
        {featureChips.length ? (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-0.5">
            {featureChips.map(({ icon: Icon, label }) => (
              <span
                key={label}
                data-text="tickets-details"
                className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary"
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </span>
            ))}
          </div>
        ) : null}
        {footnotes.length ? (
          <div className="space-y-1 border-t border-border pt-2.5">
            {footnotes.map((text, i) => (
              <p
                key={text}
                data-text="notes"
                className="flex items-start gap-1 text-[11px] leading-snug text-text-tertiary"
              >
                <sup className="mt-0.5 font-medium">{i + 1}</sup>
                <span>{text}</span>
              </p>
            ))}
          </div>
        ) : null}
        {showRemaining ? (
          <p data-text="tickets-details" className="flex items-center justify-center gap-1.5 text-xs text-text-secondary">
            <Ticket className="h-3.5 w-3.5" />
            {soldOut
              ? event.status === "Ended" ? "Sales are closed" : closedText
              : Number.isFinite(remaining) ? remainingLine : t(rsvp ? "Places available" : "Tickets available")}
          </p>
        ) : null}
        <div className="flex gap-2">
          {buildEventICS(calendarEntry) ? (
            <Button
              data-part="calendar"
              variant="outline"
              size="sm"
              className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={() => downloadICS(calendarEntry)}
            >
              <CalendarCheck className="h-4 w-4" /> {sectionTitle(event, "calendar")}
            </Button>
          ) : null}
          <Button
            data-part="share"
            variant="outline"
            size="sm"
            className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => sharePage(event.name)}
          >
            <Share2 className="h-4 w-4" /> {sectionTitle(event, "share")}
          </Button>
        </div>
        <EventTerms event={event} />
      </div>
    </div>
  );
}

// The organizer's refund terms and a way to reach them, when they've been set.
export function EventTerms({ event, className }) {
  const terms = String(event.refundSettings?.policyText || "").trim();
  const support = String(event.payments?.supportEmail || "").trim();
  if (!terms && !support) return null;
  return (
    <div data-text="notes" className={cn("space-y-1.5 border-t border-border pt-3 text-xs text-text-secondary", className)}>
      {terms ? (
        <details>
          <summary className="cursor-pointer transition-colors hover:text-foreground">{pageText(event, "Refund policy")}</summary>
          <p className="mt-1.5 whitespace-pre-line leading-relaxed">{terms}</p>
        </details>
      ) : null}
      {support ? (
        <a href={`mailto:${support}`} className="block transition-colors hover:text-foreground">{pageText(event, "Contact the organizer")}</a>
      ) : null}
    </div>
  );
}

export function GoodToKnowCard({ event, TypeIcon, language, note }) {
  const capacity = Number(event.capacity) || 0;
  return (
    <div data-card className="rounded-2xl border border-border bg-surface-subtle p-4">
      <p data-text="cards" className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
        {sectionTitle(event, "goodtoknow")}
        <SectionNoteBadge text={note} />
      </p>
      <div data-text="rows" className="space-y-3 text-sm">
        <div data-part="format" className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-text-secondary">
            <TypeIcon className="h-4 w-4" /> {sectionTitle(event, "format")}
          </span>
          <span className="text-muted-foreground">{pageText(event, event.type)}</span>
        </div>
        <div data-part="capacity" className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-text-secondary">
            <Gauge className="h-4 w-4" /> {sectionTitle(event, "capacity")}
          </span>
          <span className="text-muted-foreground">{capacity > 0 ? capacity.toLocaleString(pageLocale(event)) : pageText(event, "No limit")}</span>
        </div>
        <div data-part="language" className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-text-secondary">
            <Languages className="h-4 w-4" /> {sectionTitle(event, "language")}
          </span>
          <span className="text-muted-foreground">{language}</span>
        </div>
      </div>
    </div>
  );
}

export function AtRegistrationCard({ questions, note, title }) {
  if (!questions.length) return null;

  return (
    <div data-card className="rounded-2xl border border-border bg-surface-subtle p-4">
      <p data-text="cards" className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
        <ClipboardList className="h-4 w-4 text-muted-foreground" /> {title || "At registration"}
        <SectionNoteBadge text={note} />
      </p>
      <ul className="space-y-2">
        {questions.map((q) => (
          <li key={q} data-text="rows" className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-text-tertiary" />
            {q}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GuidelinesCard({ guidelines, note, title }) {
  if (!guidelines.length) return null;

  return (
    <div data-card className="rounded-2xl border border-border bg-surface-subtle p-4">
      <p data-text="cards" className="mb-4 flex items-center gap-2 border-b border-border pb-3 text-sm font-semibold text-foreground">
        <Accessibility className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">{title || "Dietary & Accessibility"}</span>
        <SectionNoteBadge text={note} />
      </p>
      <div className="flex flex-col gap-4">
        {guidelines.map((g, i) => {
          const cat = GUIDELINE_CATEGORY_MAP[g.category];
          return (
            <div key={g.id || i} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span data-text="rows" className="min-w-0 flex-1 text-sm font-medium text-foreground">
                  {g.label}
                </span>
                {cat ? (
                  <Badge variant={cat.variant} className="shrink-0">
                    {cat.label}
                  </Badge>
                ) : null}
              </div>
              {g.detail ? (
                <p data-text="rows-details" className="text-sm text-text-secondary">{g.detail}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
