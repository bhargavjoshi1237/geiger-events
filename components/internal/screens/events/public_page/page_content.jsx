"use client";

import React, { useEffect, useEffectEvent, useState } from "react";

import { PageBlock } from "../page_blocks";
import { PageTree } from "../page_render";
import { PageFooter } from "../page_footer";
import {
  resolveFooterSurface,
  pageBackgroundVideo,
} from "@/lib/events/theme";
import { cn } from "@/lib/utils";

import { typeIconFor } from "./constants";
import { LanguageMenu } from "./language_menu";
import { usePageData } from "./use_page_data";
import { usePageLanguage } from "./use_page_language";
import { usePageTheme } from "./use_page_theme";
import { BrandBar } from "./brand_bar";
import { BannerHero, HeroRegion, HostsBlock, galleryStripOf } from "./hero";
import { PageLayout } from "./layouts";
import {
  RegisterCard,
  GoodToKnowCard,
  AtRegistrationCard,
  GuidelinesCard,
} from "./sidebar_cards";
import { VenueDetailsDialog } from "./venue_dialog";
import { CLOSED_LABELS, rsvpClosed, rsvpSettings, takesRsvp } from "@/lib/events/rsvp/rules";
import { TicketCheckout } from "./checkout/ticket_checkout";
import { RsvpDialog, useBookingGate } from "./rsvp/rsvp_dialog";
import { useWaitingRoom } from "./waiting/use_waiting_room";
import { WaitingRoomDialog } from "./waiting/waiting_room_dialog";
import { makeDisclaimerSlot } from "./disclaimer";
import { getSectionNote } from "./section_note";
import { requiresApproval } from "@/lib/events/approval";
import { eventMoney } from "@/lib/events/money";
import { closedLabel, salesClosed } from "@/lib/events/sale_checks";
import { customSectionTitle, sectionTitle } from "@/lib/events/section_titles";
import {
  activeExpress,
  expressTicketEligible,
  expressTickets,
} from "@/lib/events/express_checkout";

export function EventPublicPageContent({
  event: loaded,
  design,
  live = false,
  onShare = null,
  themeOverride = null,
  modeSwitch = null,
}) {
  const data = usePageData({ event: loaded, live });
  const page = usePageTheme({ design, live, themeOverride });

  const { event, languages, choose: chooseLanguage } = usePageLanguage(data.event, live);
  const {
    gatedIds,
    codeInput,
    setCodeInput,
    codeBusy,
    applyAccessCode,
    now,
    wallLogo,
    tickets,
    ticketGroups,
    selected,
    setSelected,
    checkoutOpen,
    setCheckoutOpen,
    soldOverride,
    setSoldOverride,
    resumeResult,
    setResumeResult,
    recheckPayment,
    approvedResume,
    setApprovedResume,
    venueOpen,
    setVenueOpen,
    daConfig,
    guidelines,
  } = data;

  const {
    effective,
    themed,
    built,
    theme,
    accent,
    fontClass,
    wrapperStyle,
    contentWidth,
    coverClass,
    coverStyle,
    orderedBlocks,
    sidebarBlocks,
    hero,
    layout,
    sidebarLeft,
    primaryBtnStyle,
    ctaHover,
    sectionGapStyle,
    bannerOverlay,
    barLogo,
    footerLogo,
    webfonts,
    headerCfg,
    fontFaceCss,
  } = page;

  const bgVideo = themed ? pageBackgroundVideo(theme) : null;

  const soldCount = soldOverride ?? event.sold;
  const selectedTicket = tickets[selected] || tickets[0] || null;
  const tierSold =
    event.ticketSold && typeof event.ticketSold === "object"
      ? event.ticketSold
      : {};
  // The overbook buffer lets this many sell past capacity; buy_ticket and register enforce the same total.
  const capacityBuffer = Math.max(0, Number(event.capacityBuffer) || 0);
  const eventRemaining =
    event.capacity > 0 ? Math.max(0, event.capacity + capacityBuffer - soldCount) : Infinity;
  const tierQty = Number(selectedTicket?.qty) || 0;
  const tierRemaining =
    tierQty > 0
      ? Math.max(0, tierQty - (Number(tierSold[selectedTicket?.id]) || 0))
      : Infinity;
  // Batched releases cap the buyable qty to the unlocked tranches (FIFO).
  const releaseRemaining = selectedTicket?.releaseState?.hasReleases
    ? (Number.isFinite(selectedTicket.releaseState.remaining)
        ? selectedTicket.releaseState.remaining
        : Infinity)
    : Infinity;
  // Nothing to buy: people answer an invitation, and places are counted from the answers.
  const rsvp = takesRsvp(event);
  const remaining = rsvp && Number.isFinite(event.placesLeft) ? event.placesLeft : Math.min(eventRemaining, tierRemaining, releaseRemaining);
  // The organiser's own preview of a draft keeps its working buttons.
  const windowClosed = now ? rsvpClosed(event, now) : "";
  const shut = ["early", "late"].includes(windowClosed) || (rsvp && Boolean(windowClosed));
  const closed = (live || event.status !== "Draft") && (Boolean(salesClosed(event)) || shut);
  const full = Number.isFinite(remaining) && remaining <= 0;
  const soldOut = closed || (full && !(rsvp && rsvpSettings(event).waitlist !== false));
  const closedText = shut ? CLOSED_LABELS[windowClosed] : rsvp && full ? "Fully booked" : closedLabel(event);
  const checkoutRemaining = Number.isFinite(remaining) ? remaining : 9999;
  const showRemaining = event.regSettings?.showRemaining !== false;

  // In "replace" placement a plain Get Tickets click on a paid ticket lands in Express Lane.
  const express = activeExpress(event, expressTickets(event, tickets));
  const [checkoutEntry, setCheckoutEntry] = useState(null);
  const booking = useBookingGate({ event, live });
  const [rsvpOpen, setRsvpOpen] = useState(false);
  const line = useWaitingRoom({ event, live, start: () => showCheckout() });
  const openCheckout = (entry) => booking.run(() => {
    if (rsvp) {
      setRsvpOpen(true);
      return;
    }
    // Asking to be approved isn't buying; an approved guest waits for their turn when they come back to pay.
    if (requiresApproval(event)) showCheckout(entry);
    else line.run(() => showCheckout(entry));
  });
  const approvedTurn = useEffectEvent((guest) => line.run(() => {
    setApprovedResume(guest);
    setCheckoutOpen(true);
  }));
  useEffect(() => {
    if (approvedResume) approvedTurn(approvedResume);
  }, [approvedResume]);
  function showCheckout(entry) {
    const viaExpress =
      !entry &&
      express?.placement === "replace" &&
      expressTicketEligible(event, selectedTicket);
    setCheckoutEntry(viaExpress ? "express" : entry || null);
    setCheckoutOpen(true);
  }

  const closeCheckout = () => {
    setCheckoutOpen(false);
    setCheckoutEntry(null);
    setResumeResult(null);
    setApprovedResume(null);
  };

  const disclaimerSlot = makeDisclaimerSlot(event);

  const regQuestions = Array.isArray(event.questions)
    ? event.questions.map((q) => q.label).filter(Boolean)
    : [];
  const TypeIcon = typeIconFor(event.type);
  const tags =
    Array.isArray(event.tags) && event.tags.length ? event.tags : [event.type];
  const coHosts = Array.isArray(event.team)
    ? event.team
        .filter((m) => ["Owner", "Admin", "Co-host"].includes(m.role))
        .map((m) => m.name)
        .filter(Boolean)
    : [];
  const teamAvatars = new Map(
    (Array.isArray(event.team) ? event.team : [])
      .filter((m) => m?.name && m.avatarUrl)
      .map((m) => [m.name, m.avatarUrl]),
  );
  const hosts = [event.organizer, ...coHosts]
    .filter((h, i, arr) => h && arr.indexOf(h) === i)
    .map((name, i) => ({
      name,
      avatarUrl:
        (i === 0 ? event.organizerAvatar || wallLogo : "") ||
        teamAvatars.get(name) ||
        "",
    }));
  const language = languages.map((l) => l.native).join(", ");

  const sidebarCards = {
    register: (
      <RegisterCard
        event={event}
        now={now}
        accent={accent}
        gatedIds={gatedIds}
        codeInput={codeInput}
        setCodeInput={setCodeInput}
        codeBusy={codeBusy}
        applyAccessCode={applyAccessCode}
        tickets={tickets}
        ticketGroups={ticketGroups}
        selected={selected}
        setSelected={setSelected}
        soldOut={soldOut}
        remaining={remaining}
        showRemaining={showRemaining}
        primaryBtnStyle={primaryBtnStyle}
        ctaHover={ctaHover}
        note={getSectionNote(event, "register")}
        onCheckout={openCheckout}
        express={express}
        rsvp={rsvp}
        closedText={closedText}
      />
    ),
    goodtoknow: (
      <GoodToKnowCard
        event={event}
        TypeIcon={TypeIcon}
        language={language}
        note={getSectionNote(event, "goodtoknow")}
      />
    ),
    atregistration: regQuestions.length ? (
      <AtRegistrationCard
        questions={regQuestions}
        title={sectionTitle(event, "atregistration")}
        note={getSectionNote(event, "atregistration")}
      />
    ) : null,
    guidelines: guidelines.length ? (
      <GuidelinesCard
        guidelines={guidelines}
        title={sectionTitle(event, "guidelines")}
        note={getSectionNote(event, "guidelines")}
      />
    ) : null,
  };

  const heroRegion = (
    <HeroRegion
      event={event}
      effective={effective}
      hero={hero}
      themed={themed}
      theme={theme}
      tags={tags}
      TypeIcon={TypeIcon}
      hosts={hosts}
      onVenueClick={() => setVenueOpen(true)}
    />
  );

  // Sections with content of their own show even when the design was saved before they existed.
  const placed = new Set([...orderedBlocks, ...sidebarBlocks].map((b) => b.type));
  const filled = { speakers: event.speakers ?? event.speakerIds, ondemand: event.videos, stays: event.stays ?? event.stayIds };
  const contentBlocks = [
    ...orderedBlocks,
    ...Object.entries(filled)
      .filter(([type, items]) => Array.isArray(items) && items.length > 0 && !placed.has(type))
      .map(([type]) => ({ id: type, type })),
    ...(Array.isArray(event.infographics) && event.infographics.length
      ? [{ id: "infographics", type: "infographics" }]
      : []),
  ];

  const sidebarNodes = sidebarBlocks.map((b) => ({
    id: b.id,
    type: b.type,
    node:
      b.type in sidebarCards ? (
        <React.Fragment key={b.id}>{sidebarCards[b.type]}</React.Fragment>
      ) : (
        <PageBlock key={b.id} block={b} event={event} accent={accent} />
      ),
  }));

  const brandBar = (
    <BrandBar
      headerCfg={headerCfg}
      barLogo={barLogo}
      primaryBtnStyle={primaryBtnStyle}
      ctaHover={ctaHover}
      onShare={onShare}
    />
  );

  const layoutCtx = {
    event,
    theme,
    themed,
    accent,
    contentWidth,
    sectionGapStyle,
    coverClass,
    coverStyle,
    bannerOverlay,
    hero,
    sidebarLeft,
    brandBar,
    header: { cfg: headerCfg, logo: barLogo, onShare },
    modeSwitch,
    now,
    guidelines,
    regQuestions,
    heroRegion,
    disclaimerSlot,
    parts: {
      gallery: galleryStripOf(event, effective),
      hostsBlock: <HostsBlock event={event} hosts={hosts} />,
    },
    blocks: contentBlocks.map((b) => ({
      ...b,
      navLabel: customSectionTitle(event, b.type),
      node: <PageBlock key={b.id} block={b} event={event} accent={accent} />,
    })),
    sidebarNodes,
    sidebarRest: sidebarNodes.filter((b) => b.type !== "register"),
    register: sidebarCards.register,
    meta: { tags, TypeIcon, hosts, language },
    cta: {
      tickets,
      selected,
      setSelected,
      soldOut,
      closed,
      closedLabel: closedText,
      remaining,
      showRemaining,
      soldCount,
      eventRemaining,
      express,
      primaryBtnStyle,
      ctaHover,
      onCheckout: openCheckout,
      money: eventMoney(event),
      accessCode: { gatedIds, codeInput, setCodeInput, codeBusy, applyAccessCode },
    },
  };

  return (
    <div
      className={cn(
        "text-foreground",
        // Room for a layout that pins its buy bar across the bottom of a phone.
        "max-md:has-[[data-phone-dock]]:pb-[calc(76px+env(safe-area-inset-bottom))]",
        themed ? "ev-themed min-h-screen bg-background" : fontClass,
      )}
      style={wrapperStyle}
      lang={event.locale}
    >
      <LanguageMenu languages={languages} locale={event.locale} onChoose={chooseLanguage} />
      {webfonts.map((w) => (
        <link key={w.css} rel="stylesheet" href={w.css} precedence="default" />
      ))}
      {fontFaceCss ? (
        <style dangerouslySetInnerHTML={{ __html: fontFaceCss }} />
      ) : null}

      {bgVideo ? (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-black"
        >
          <video
            src={bgVideo.url}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            className="h-full w-full object-cover"
          />
          {bgVideo.scrim ? (
            <div
              className="absolute inset-0"
              style={{ backgroundColor: bgVideo.scrim }}
            />
          ) : null}
        </div>
      ) : null}

      {built ? (
        hero === "none" && !headerCfg ? null : (
          <div
            className="relative z-10 mx-auto px-4 pt-12 sm:px-6 lg:px-8"
            style={{ maxWidth: contentWidth }}
          >
            {disclaimerSlot("top", "mb-8")}
            {brandBar}
            {hero === "banner" ? (
              <BannerHero
                event={event}
                tags={tags}
                coverClass={coverClass}
                coverStyle={coverStyle}
                bannerOverlay={bannerOverlay}
              />
            ) : null}
            <div
              className={cn("min-w-0", themed ? "flex flex-col" : "space-y-10")}
              style={sectionGapStyle}
            >
              {heroRegion}
              {disclaimerSlot("hero")}
            </div>
          </div>
        )
      ) : (
        <PageLayout layout={layout} ctx={layoutCtx} />
      )}

      {built ? (
        <div className="relative z-10">
          <PageTree
            tree={effective.tree}
            event={event}
            accent={accent}
            slots={sidebarCards}
            runScripts={live}
            brand={{
              logo: theme?.logo?.url || "",
              siteName: theme?.source?.siteName || "",
              accent: accent.color,
            }}
          />
        </div>
      ) : null}

      {disclaimerSlot(
        "above-footer",
        "relative z-10 mx-auto w-full px-4 pb-8 sm:px-6 lg:px-8",
        { maxWidth: contentWidth },
      )}

      <div className="relative z-10">
        <PageFooter
          footer={effective.footer}
          accent={accent}
          logo={footerLogo}
          surface={themed ? resolveFooterSurface(theme) : null}
          contentWidth={contentWidth}
        />
      </div>

      {disclaimerSlot(
        "below-footer",
        "relative z-10 mx-auto w-full px-4 pt-8 sm:px-6 lg:px-8",
        { maxWidth: contentWidth },
      )}

      {booking.dialog}
      <RsvpDialog open={rsvpOpen} onClose={() => setRsvpOpen(false)} event={event} live={live} accent={accent} daConfig={daConfig} known={booking.known} />

      <WaitingRoomDialog event={event} line={line} accent={accent} />
      <TicketCheckout
        open={checkoutOpen && !(rsvp && !resumeResult) && (!approvedResume || line.clear)}
        onClose={closeCheckout}
        turn={line.turn}
        onTurnEnd={() => {
          closeCheckout();
          line.ranOut();
        }}
        entry={checkoutEntry}
        event={event}
        ticket={tickets[selected]}
        tickets={tickets}
        remaining={checkoutRemaining}
        live={live}
        accent={accent}
        resumeResult={resumeResult}
        onRecheckPayment={recheckPayment}
        approvedResume={approvedResume}
        daConfig={daConfig}
        onPurchased={(res) => {
          if (typeof res.sold === "number") setSoldOverride(res.sold);
          line.finish();
        }}
      />

      <VenueDetailsDialog
        open={venueOpen}
        onClose={() => setVenueOpen(false)}
        venueId={event.venueId}
        accent={accent}
        fallback={{
          name: event.venue,
          address: event.address,
          city: event.city,
        }}
      />
    </div>
  );
}
