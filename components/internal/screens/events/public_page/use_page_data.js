"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { validateEventAccessCode } from "@/lib/supabase/access_codes";
import { gatedTicketIds } from "@/lib/events/access_codes";
import { eventBundles, bundlePrice, bundleTicketCount } from "@/lib/events/bundles";
import {
  resolveTicketReleases,
  releaseSummaryForTicket,
} from "@/lib/events/ticket_releases";
import { ticketClosedLabel, ticketWindow } from "@/lib/events/ticket_rules";
import { listEventTicketsResolved } from "@/lib/supabase/ticketing";
import { getVenue } from "@/lib/supabase/venues";
import { getWallByProject } from "@/lib/supabase/event_wall";
import { getPublicDietaryConfig } from "@/lib/supabase/dietary";

import { returningPayment } from "./checkout/gateway_payment";
import { useMemberOffer } from "./checkout/use_member_offer";
import { verifyPayment } from "./checkout/verify_payment";
import { buildTickets, groupTickets } from "./tickets";

export function usePageData({ event: loaded, live, shared = false }) {
  const [resolvedTickets, setResolvedTickets] = useState(null);

  // Each code the visitor has entered, with the tickets it opens; the rest of the page reads them off the event.
  const [unlocks, setUnlocks] = useState([]);
  const event = useMemo(() => (unlocks.length ? { ...loaded, accessCodes: unlocks } : loaded), [loaded, unlocks]);
  const unlockedCodes = Object.fromEntries(unlocks.flatMap((u) => u.ticketIds.map((id) => [String(id), u.code])));
  const gatedIds = gatedTicketIds(loaded);
  const [codeInput, setCodeInput] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);

  const [now, setNow] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => alive && setNow(new Date()));
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const [wallLogo, setWallLogo] = useState("");
  const needsWallLogo = !event.organizerAvatar && !!event.projectId;
  useEffect(() => {
    if (!needsWallLogo) return;
    let alive = true;
    getWallByProject(event.projectId).then((wall) => {
      if (alive) setWallLogo(wall?.logoUrl || "");
    });
    return () => {
      alive = false;
    };
  }, [needsWallLogo, event.projectId]);

  const priceById = Object.fromEntries(
    (Array.isArray(event.tickets) ? event.tickets : []).map((t) => [String(t.id), Number(t.price) || 0]),
  );
  const soldMap =
    event.ticketSold && typeof event.ticketSold === "object" ? event.ticketSold : {};
  const soldOutAtMap =
    event.releaseSoldOutAt && typeof event.releaseSoldOutAt === "object"
      ? event.releaseSoldOutAt
      : {};
  const listed = buildTickets(event, resolvedTickets);
  // Some members may buy before everyone else, so ask only when a ticket hasn't opened yet.
  const member = useMemberOffer(event.id, live && Boolean(now) && listed.some((t) => ticketWindow(t.rules, event.timezone).opensAt > now));
  const baseTickets = listed
    .filter((t) => !gatedIds.has(String(t.id)) || unlockedCodes[String(t.id)])
    .map((t) =>
      gatedIds.has(String(t.id)) && unlockedCodes[String(t.id)]
        ? { ...t, accessCode: unlockedCodes[String(t.id)] }
        : t,
    )
    // Attach each ticket's release resolution so cards + checkout can show
    // "Release 2 on sale · 34 left" / "Next release 1 Oct" and cap quantity.
    .map((t) => {
      const sold = Number(soldMap[t.id]) || 0;
      const releaseState = resolveTicketReleases(t, {
        sold,
        soldOutAtMap,
        now: now || new Date(),
      });
      // Why this ticket can't be bought at the moment: its sales haven't opened, or they have closed.
      const saleNote = ticketClosedLabel(t, event, now || new Date(), { headStartHours: member?.headStartHours || 0 });
      return {
        ...t,
        sold,
        saleNote,
        // The organiser's own preview of a draft keeps its working buttons.
        offSale: Boolean(saleNote) && (live || event.status !== "Draft"),
        soldOut:
          (Number(t.qty) > 0 && sold >= Number(t.qty)) ||
          (releaseState.hasReleases && (releaseState.remaining || 0) <= 0),
        releaseState,
        releaseNote: releaseState.hasReleases
          ? releaseSummaryForTicket(t, { sold, soldOutAtMap, now: now || new Date() })
          : "",
      };
    });
  const bundleOptions = eventBundles(event).map((b) => ({
    id: null,
    bundleId: b.id,
    name: b.name,
    price: bundlePrice(b, priceById),
    qty: 0,
    note: b.description || `${bundleTicketCount(b)} tickets together`,
  }));
  const tickets = [...baseTickets, ...bundleOptions];
  const ticketGroups = groupTickets(event, tickets);

  // Until the visitor picks, preselect the second ticket, or the first one still on sale.
  const [picked, setSelected] = useState(null);
  const onSale = (t) => Boolean(t) && !t.soldOut && !t.offSale;
  const preferred = onSale(tickets[1]) ? 1 : tickets.findIndex(onSale);
  const selected = picked != null && picked < tickets.length ? picked : Math.max(0, preferred);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const applyAccessCode = async () => {
    const code = codeInput.trim();
    if (!code) return;
    setCodeBusy(true);
    const res = await validateEventAccessCode(event.id, code);
    setCodeBusy(false);
    if (res.ok && res.ticketIds.length) {
      const opened = { code: res.code || code, ticketIds: res.ticketIds.map(String) };
      setUnlocks((prev) => [...prev.filter((u) => u.code !== opened.code), opened]);
      setCodeInput("");
      toast.success("Tickets unlocked.");
    } else {
      toast.error("That code isn't valid for this event.");
    }
  };

  const [soldOverride, setSoldOverride] = useState(null);
  const [resumeResult, setResumeResult] = useState(null);
  // A payment the buyer left this page to approve, still waiting for them.
  const [openPayment, setOpenPayment] = useState(null);
  const [approvedResume, setApprovedResume] = useState(null);
  const [venueOpen, setVenueOpen] = useState(false);
  const [daConfig, setDaConfig] = useState(null);
  const [venueData, setVenueData] = useState(null);

  useEffect(() => {
    let alive = true;
    if (event.projectId) {
      getPublicDietaryConfig(event.projectId).then(
        (c) => alive && setDaConfig(c),
      );
    }
    if (event.venueId) {
      getVenue(event.venueId).then((v) => alive && setVenueData(v));
    }
    return () => {
      alive = false;
    };
  }, [event.projectId, event.venueId]);

  // Read again when the event's own ticket list changes, so a preview follows edits.
  const savedTickets = JSON.stringify(loaded.tickets ?? null);
  useEffect(() => {
    // A shared draft or version brings its own tickets; these are the ones on sale now.
    if (!event.id || shared) return undefined;
    let alive = true;
    listEventTicketsResolved(event.id).then((rows) => alive && setResolvedTickets(rows ?? []));
    return () => {
      alive = false;
    };
  }, [event.id, savedTickets, shared]);

  const guidelines = [
    ...(Array.isArray(venueData?.guidelines) ? venueData.guidelines : []),
    ...(Array.isArray(event.guidelines) ? event.guidelines : []),
  ].filter((g) => g && g.label);

  const confirmPayment = async (sessionId, payChannel) => {
    const loading = toast.loading("Confirming your payment…");
    const data = await verifyPayment(sessionId, payChannel);
    toast.dismiss(loading);
    if (typeof data.sold === "number") setSoldOverride(data.sold);
    setResumeResult({
      ok: Boolean(data.ok),
      paid: Boolean(data.paid),
      retry: Boolean(data.retry),
      orderId: data.orderId,
      sessionId,
      payChannel,
      error: data.error,
      ticket: data.ticket,
      quantity: data.quantity,
      name: data.name,
      email: data.email,
      seatLabel: data.seatLabel,
    });
    setCheckoutOpen(true);
    // An unsettled payment keeps its session in the address, so a reload checks it again.
    if (!data.retry) window.history.replaceState({}, "", window.location.pathname);
  };

  const recheckPayment = () => {
    setCheckoutOpen(false);
    confirmPayment(resumeResult.sessionId, resumeResult.payChannel);
  };

  useEffect(() => {
    if (!live || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session_id");
    const canceled = params.get("canceled");
    if (sessionId) {
      const payChannel = params.get("pay");
      returningPayment(params).then((payment) => {
        if (!payment) return confirmPayment(sessionId, payChannel);
        setOpenPayment(payment);
        return setCheckoutOpen(true);
      });
    } else if (canceled) {
      toast.message("Checkout cancelled. You haven't been charged.");
      window.history.replaceState({}, "", window.location.pathname);
    } else if (params.get("approved")) {
      const contact = {
        name: params.get("name") || "",
        email: params.get("email") || "",
      };
      window.history.replaceState({}, "", window.location.pathname);
      Promise.resolve().then(() => {
        setApprovedResume(contact);
        setCheckoutOpen(true);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    event,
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
    openPayment,
    setOpenPayment,
    approvedResume,
    setApprovedResume,
    venueOpen,
    setVenueOpen,
    daConfig,
    guidelines,
  };
}
