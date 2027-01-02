"use client";

import { Check, MapPin, UserCheck } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@geiger/ui/avatar";
import { Button } from "@geiger/ui/button";
import { cn } from "@/lib/utils";
import { requiresApproval } from "@/lib/events/approval";
import { pageText } from "@/lib/events/page_text";
import { sectionTitle } from "@/lib/events/section_titles";
import { eventTime, eventWhen, formatDay, pageLocale } from "@/lib/events/when";
import { FollowButton } from "@/components/internal/screens/discovery/public_follow";

import { MarkedTitle } from "../event_name";
import { initials } from "../../sample_data";
import { MONTHS } from "../constants";
import { AccessCodeField, EventTerms, ExtraButtons, GuestListLine } from "../sidebar_cards";
import { CoverImage, VisitorTime } from "../hero";
import { TicketBadge } from "../ticket_badge";
import { Anchored, Shell } from "./shared";

function parseYmd(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return null;
  return { y, m, d };
}

function LumaTicketCard({ ctx }) {
  const { event, accent, cta } = ctx;
  const { tickets, selected, setSelected, soldOut, blocked, onCheckout, primaryBtnStyle, ctaHover } = cta;
  const list = Array.isArray(tickets) && tickets.length ? tickets : [];
  const current = list[selected] || list[0] || null;
  const price = current ? Number(current.price) || 0 : 0;
  const fmtPrice = (n) => (Number(n) > 0 ? cta.money(n) : pageText(event, "Free"));
  const requireApproval = requiresApproval(event);

  return (
    <div data-card className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
      <p data-text="cards" className="border-b border-border bg-surface-card px-4 py-2.5 text-sm font-semibold text-foreground">
        {pageText(event, cta.rsvp ? "RSVP" : "Tickets")}
      </p>

      <div className="divide-y divide-border">
        {cta.rsvp ? <div className="px-4 py-3.5 empty:hidden"><GuestListLine event={event} /></div> : null}
        {requireApproval ? (
          <div className="flex items-start gap-3 px-4 py-3.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface-card text-text-secondary">
              <UserCheck className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">
                Approval Required
              </span>
              <span className="block text-sm text-text-secondary">
                Your registration is subject to host approval.
              </span>
            </span>
          </div>
        ) : null}

        <div className="space-y-2 px-4 py-3.5">
          {list.length > 1 ? (
            <>
              <p data-text="tickets-details" className="text-xs font-medium text-text-secondary">{sectionTitle(event, "register")}</p>
              <div className="space-y-2">
                {list.map((t, i) => {
                  const isActive = (selected ?? 0) === i;
                  return (
                    <button
                      key={t.id || t.name || i}
                      type="button"
                      onClick={() => setSelected(i)}
                      style={isActive ? { borderColor: accent.color } : undefined}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                        isActive
                          ? "bg-surface-card"
                          : "border-border bg-transparent hover:bg-surface-card",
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
                        <span data-text="tickets" className="block truncate text-sm font-medium text-foreground">{t.name}</span>
                        {t.saleNote ? <span data-text="tickets-details" className="block truncate text-xs text-text-secondary">{pageText(event, t.saleNote)}</span> : null}
                      </span>
                      <TicketBadge ticket={t} />
                      <span data-text="prices" className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                        {t.soldOut ? pageText(event, "Sold Out") : fmtPrice(t.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <p data-text="tickets-details" className="text-xs font-medium text-text-secondary">{current?.name || ""}</p>
              <p data-text="prices" className="text-2xl font-semibold tabular-nums text-foreground">
                {fmtPrice(price)}
              </p>
            </>
          )}
        </div>

        <div className="space-y-3 px-4 py-3.5">
          <Button
            data-text="buy-button"
            style={blocked ? undefined : primaryBtnStyle}
            disabled={blocked}
            className={cn(
              "w-full rounded-lg disabled:opacity-60",
              blocked || !ctaHover ? "hover:opacity-90" : ctaHover,
            )}
            onClick={() => onCheckout(null)}
          >
            {soldOut ? cta.soldOutAction : requireApproval && !cta.rsvp ? pageText(event, "Request To Join") : cta.buyLabel}
          </Button>
          <ExtraButtons event={event} primaryBtnStyle={primaryBtnStyle} ctaHover={ctaHover} />
          <AccessCodeField event={event} {...cta.accessCode} />
        </div>
      </div>
    </div>
  );
}

export function LumaLayout({ ctx }) {
  const {
    event,
    contentWidth,
    brandBar,
    blocks,
    sidebarRest,
    disclaimerSlot,
    meta,
    coverClass,
    coverStyle,
  } = ctx;

  const hosts = meta?.hosts || [];
  const primaryHost = hosts[0] || null;
  const tags = Array.isArray(event.tags) && event.tags.length
    ? event.tags
    : event.type
      ? [event.type]
      : [];

  const ymd = parseYmd(event.date);
  const when = eventWhen(event);
  const styled = event.timezoneSettings?.dateStyle || when.lastDay;
  const dateHead = when.date && !styled ? formatDay(event.date, pageLocale(event), { weekday: "long", month: "long", day: "numeric" }) : when.date || pageText(event, "Date to be announced");
  const timeLine = eventTime(event, { zone: true });
  const city = event.city && event.city !== "Remote" ? event.city : "";
  const locSub = [city, event.address && event.address !== city ? event.address : ""]
    .filter(Boolean)
    .join(" · ");

  const description = event.summary || event.description || "";

  return (
    <Shell width={contentWidth} className="relative z-10 py-10 sm:py-14">
      {disclaimerSlot("top", "mb-8")}
      {brandBar}

      <div className="mx-auto grid w-full max-w-[920px] grid-cols-1 gap-10 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-12">
        {/* Left rail — cover, presenter, hosts */}
        <div className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:self-start">
          <div data-card className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
            <div data-cover-box
              className={cn(
                "relative aspect-[4/5] w-full overflow-hidden",
                event.coverUrl ? "" : coverClass,
              )}
              style={event.coverUrl ? undefined : coverStyle}
            >
              <CoverImage event={event} />
            </div>
          </div>

          {primaryHost ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <Avatar className="h-8 w-8 shrink-0 border border-border">
                  {primaryHost.avatarUrl ? (
                    <AvatarImage src={primaryHost.avatarUrl} alt="" className="object-contain p-1" />
                  ) : null}
                  <AvatarFallback className="bg-surface-card text-xs text-muted-foreground">
                    {initials(primaryHost.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p data-text="host" className="text-[11px] leading-tight text-text-tertiary">{sectionTitle(event, "hostedby")}</p>
                  <p data-text="host" className="flex min-w-0 items-center gap-0.5 text-sm font-semibold text-foreground">
                    <span className="truncate">{primaryHost.name}</span>
                  </p>
                </div>
                {event.projectId ? (
                  <FollowButton
                    projectId={event.projectId}
                    organiserName={primaryHost.name}
                    subtle
                  />
                ) : null}
              </div>
            </div>
          ) : null}

          {hosts.length > 1 ? (
            <div>
              <p data-text="cards" className="text-sm font-semibold text-foreground">{sectionTitle(event, "cohost")}</p>
              <div className="mt-2 space-y-3 border-t border-border pt-3">
                {hosts.slice(1).map((h) => (
                  <div key={h.name} className="flex items-center gap-2.5">
                    <Avatar className="h-7 w-7 shrink-0 border border-border">
                      {h.avatarUrl ? (
                        <AvatarImage src={h.avatarUrl} alt="" className="object-contain p-1" />
                      ) : null}
                      <AvatarFallback className="bg-surface-card text-[11px] text-muted-foreground">
                        {initials(h.name)}
                      </AvatarFallback>
                    </Avatar>
                    <p data-text="host" className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                      {h.name}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <EventTerms event={event} />

          {tags.length ? (
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <span
                  key={t}
                  data-text="tags"
                  className="rounded-full border border-border px-2.5 py-1 text-xs text-text-secondary"
                >
                  # {t}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {/* Right column — title, facts, tickets, content */}
        <div className="min-w-0">
          <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-[2.75rem] sm:leading-[1.05]">
            <MarkedTitle>{event.name}</MarkedTitle>
          </h1>

          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-surface-card leading-none">
                <span className="text-[9px] font-semibold tracking-wide text-muted-foreground">
                  {ymd ? MONTHS[ymd.m - 1] : ""}
                </span>
                <span className="text-base font-bold text-foreground">{ymd ? ymd.d : ""}</span>
              </span>
              <span className="min-w-0 pt-0.5">
                <span data-text="facts" className="block text-[15px] font-semibold text-foreground">{dateHead}</span>
                {timeLine ? (
                  <span data-text="facts-details" className="block text-sm text-text-secondary">{timeLine}</span>
                ) : null}
                <VisitorTime event={event} text="facts-details" className="block text-sm text-text-tertiary" />
              </span>
            </div>

            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-text-secondary">
                <MapPin className="h-5 w-5" />
              </span>
              <span className="min-w-0 pt-0.5">
                <span data-text="facts" className="block text-[15px] font-semibold text-foreground">
                  {[event.venue, event.location?.room].filter(Boolean).join(", ") || pageText(event, event.type === "Online" ? "Online" : "Venue to be announced")}
                </span>
                {locSub ? (
                  <span data-text="facts-details" className="block text-sm text-text-secondary">{locSub}</span>
                ) : null}
              </span>
            </div>
          </div>

          <div id={ctx.anchor("tickets")} className="mt-6 scroll-mt-24">
            <LumaTicketCard ctx={ctx} />
          </div>

          <div className="mt-8">
            <p data-text="headings" className="border-b border-border pb-2 text-sm font-semibold text-foreground">
              {sectionTitle(event, "about")}
            </p>
            <div className="space-y-4 pt-4 text-[15px] leading-relaxed text-foreground/90">
              {description ? <p data-text="about">{description}</p> : null}
              {disclaimerSlot("hero")}
              {blocks.map((b) => (
                <Anchored key={b.id} ctx={ctx} block={b} />
              ))}
              {sidebarRest.map((b) => b.node)}
              {disclaimerSlot("content")}
            </div>
          </div>

          <div className="mt-8">
            <p data-text="headings" className="border-b border-border pb-2 text-sm font-semibold text-foreground">
              {sectionTitle(event, "location")}
            </p>
            <p data-text="location" className="pt-3 text-sm font-medium text-foreground">
              {event.venue || pageText(event, event.type === "Online" ? "Online" : "Venue to be announced")}
            </p>
            {event.address ? (
              <p data-text="location-details" className="text-sm text-text-secondary">{event.address}</p>
            ) : null}
            {city ? <p data-text="location-details" className="text-sm text-text-secondary">{city}</p> : null}
          </div>
        </div>
      </div>
    </Shell>
  );
}
