"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { readRef } from "@/addons/affiliates/lib/attribution";
import { lineToken } from "@/lib/events/line_token";
import { validateEventDiscount, discountBase } from "@/lib/supabase/discounts";
import { forgetHeldSeats, holdSeats, releaseSeats } from "@/lib/supabase/seating";
import { linesName } from "@/lib/orders/lines";
import { eventLevels } from "@/lib/seating/levels";
import { soldOnMap } from "@/lib/seating/zones";
import { MAX_HELD_SEATS, seatLine } from "@/lib/seating/seat_rules";
import { holdBooths } from "@/lib/supabase/expo";
import { registerForEvent } from "@/lib/supabase/registrations";
import { getUser } from "@/lib/supabase/user";
import {
  splitRegistrationAnswers,
  DIETARY_ANSWER_PREFIX,
} from "@/lib/events/registration_answers";
import {
  getPublicTicketQuestions,
  saveTicketAnswers,
} from "@/lib/supabase/ticket_questions";

import { activePurchaseDisclaimer } from "@/lib/events/purchase_disclaimer";
import {
  EXPRESS_NAME,
  activeExpress,
  expressClicks,
  expressConfig,
  expressQtyCap,
  expressTickets,
} from "@/lib/events/express_checkout";

import { gatedTicketIds } from "@/lib/events/access_codes";
import { requiresApproval as eventRequiresApproval } from "@/lib/events/approval";
import { questionsToAsk } from "@/lib/events/rsvp/rules";
import { donationProblem } from "@/lib/events/donation";
import { eventMoney } from "@/lib/events/money";
import { buildPurchasableSelections } from "@/lib/events/purchasables";
import { accessProblem } from "@/lib/events/sale_checks";
import { ticketMinimum } from "@/lib/events/ticket_rules";
import { visitStep } from "@/lib/visits/client";

import { makeDisclaimerSlot } from "../disclaimer";
import { forgetKeptSeats, keepSeats, keptSeats } from "./kept_seats";
import { derivePricing } from "./pricing";
import {
  seatKey,
  buildSelections,
  buildAttendees,
  buildTicketAnswers,
  placesByTicket,
  questionForms,
  refusedSeats,
} from "./order_payload";
import { dropPaymentFromAddress, keepPaymentInAddress, paymentInAddress } from "./payment_address";
import { useAutoSeats } from "./use_auto_seats";
import { useCheckoutOffer } from "./use_member_offer";
import { validateCheckoutDetails } from "./validate";
import { afterFailure, verifyPayment } from "./verify_payment";

// Buyer-facing text for each rejection reason the discount RPC can return.
// Codes are scoped per ticket now, so "not_allowed" means this ticket rather
// than this event.
function discountReasonMessage(reason) {
  switch (reason) {
    case "limit":
      return "This code has reached its limit.";
    case "not_allowed":
      return "This code doesn't work on this ticket.";
    case "pending":
      return "This code isn't active yet.";
    case "expired":
      return "This code has expired.";
    case "min_qty":
      return "This code needs a larger quantity.";
    case "max_qty":
      return "This code can't be used on this many tickets.";
    default:
      return "That code isn't valid.";
  }
}

// Express Lane skips the details form, so the name typed beside the card is saved on the payment before it's made.
async function saveBuyerName({ sessionId, pay }, name) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/name`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, pay, name }),
    });
    if (res.ok) return "";
    return (await res.json()).error;
  } catch {
    return "We couldn't reach the server. Check your connection and try again.";
  }
}

export function useCheckout({
  open,
  event,
  ticket: baseTicket,
  tickets: pageTickets,
  remaining,
  live,
  entry,
  onPurchased,
  resumeResult,
  openPayment,
  approvedResume,
  daConfig,
  onRecheckPayment,
}) {
  const disclaimerSlot = makeDisclaimerSlot(event);
  const seating = event?.seating || null;
  const seatingOn = Boolean(seating?.seatMapId);
  // "Selection by price" assigns the seats itself; a buyer sent on to the map picks there first, whatever the event's own order is.
  const byPrice = entry === "price" && seatingOn;
  const seatMode = byPrice ? "map-first" : seating?.mode || "map-first";
  const [seatSel, setSeatSel] = useState(null);
  const [autoOn, setAutoOn] = useState(true);
  // A ticket, bundle or package that isn't sold in any section has nothing to pick on the map.
  const offMap = seatingOn && !!baseTicket && !soldOnMap(event, baseTicket);

  const expo = event?.expo || null;
  const expoOn = !seatingOn && Boolean(expo?.hallMapId);
  const [boothSel, setBoothSel] = useState(null);

  // With the ticket chosen first, a seat elsewhere moves the order to that seat's ticket. A bundle or an approved request keeps its own.
  const seatsMoveTicket = seatMode === "type-first" && !baseTicket?.bundleId && !approvedResume;
  const ticketMoved =
    seatsMoveTicket && Boolean(seatSel?.ticketId) && (seatSel.lines?.length > 1 || String(seatSel.ticketId) !== String(baseTicket?.id));
  const chosenOnMap =
    seatingOn && (seatMode === "map-first" || ticketMoved) && seatSel?.ticketId && !seatSel.auto
      ? (event?.tickets || []).find((t) => String(t.id) === String(seatSel.ticketId)) || null
      : null;
  // An access-code ticket is unlocked on the page, so its code comes from there.
  const unlockCode = chosenOnMap && pageTickets?.find((t) => String(t.id) === String(chosenOnMap.id))?.accessCode;
  const seatTicket = unlockCode ? { ...chosenOnMap, accessCode: unlockCode } : chosenOnMap;
  // Set only when the seats are sold under different tickets.
  const mixedLines = chosenOnMap && seatSel.lines?.length > 1 ? seatSel.lines : null;
  const boothTicket =
    expoOn && boothSel?.ticketId
      ? (event?.tickets || []).find((t) => String(t.id) === String(boothSel.ticketId)) || null
      : null;

  const defaultEntryStep =
    (seatingOn && !offMap && (seating?.mode || "map-first") === "map-first" && "seats") ||
    (expoOn && "booths") ||
    "details";

  // Express Lane: the page's ticket list narrowed to what can go straight to Stripe.
  const expressCfg = expressConfig(event);
  const expressOptions = expressTickets(
    event,
    pageTickets?.length ? pageTickets : baseTicket ? [baseTicket] : [],
  );
  // A limit per person needs the buyer's email first, which this route skips.
  const expressOn = entry === "express" && !(Number(event?.resaleRule?.maxPerBuyer) > 0) && !!activeExpress(event, expressOptions);
  const expressDefault =
    (expressCfg.defaultTicket === "selected"
      ? expressOptions.find((t) => t === baseTicket || String(t.id) === String(baseTicket?.id))
      : expressOptions.find((t) => String(t.id) === String(expressCfg.defaultTicket))) ||
    expressOptions[0] ||
    null;
  const [expressTicketId, setExpressTicketId] = useState(null);
  const expressTicket = expressOn
    ? (expressTicketId != null
        ? expressOptions.find((t) => String(t.id) === String(expressTicketId))
        : null) || expressDefault
    : null;
  const ticket = seatTicket || boothTicket || expressTicket || baseTicket;
  const [askedQty, setQty] = useState(1);
  // Seats and booths set the number themselves; otherwise an order starts at the ticket's minimum.
  const countPicked = Boolean(seatSel?.seatIds?.length || boothSel?.boothIds?.length);
  const ruledTicket = countPicked || ticket?.bundleId ? null : (event?.tickets || []).find((t) => String(t.id) === String(ticket?.id));
  const qty = Math.max(askedQty, ticketMinimum(ruledTicket));

  const entryStep = expressOn
    ? "express"
    : entry === "price"
      ? (expoOn && "booths") || "details"
      : entry === "seats" &&
          seatingOn &&
          (seating?.mode || "map-first") === "map-first"
        ? "seats"
        : defaultEntryStep;
  const [step, setStep] = useState(entryStep);
  const [payInParts, setPayInParts] = useState(false);
  const [payCurrency, setPayCurrency] = useState(null);
  const [slotId, setSlotId] = useState(null);
  const [purSelections, setPurSelections] = useState({});
  const [discountInput, setDiscountInput] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState(null);
  const [discountBusy, setDiscountBusy] = useState(false);
  const [donationAmount, setDonationAmount] = useState(0);
  const [donationCustom, setDonationCustom] = useState("");
  const [attendees, setAttendees] = useState([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [retryStep, setRetryStep] = useState("details");
  const [gateChecked, setGateChecked] = useState(false);
  const acceptedAtRef = useRef(null);

  const seatHoldRef = useRef(null);
  useEffect(() => {
    seatHoldRef.current = seatSel?.seatIds?.length ? seatSel.token : null;
  }, [seatSel]);

  // True while a payment may still turn out to be made: it stays in the address, so a reload asks about it again.
  const unclearRef = useRef(false);
  const keepHoldRef = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    keepHoldRef.current = false;
    acceptedAtRef.current = null;
    forgetKeptSeats();
    return () => {
      if (!keepHoldRef.current && seatHoldRef.current && event?.id) {
        releaseSeats(event.id, seatHoldRef.current);
      }
      if (!keepHoldRef.current && !unclearRef.current) dropPaymentFromAddress();
    };
  }, [open, event?.id]);

  // Coming back from Stripe opens this too, and isn't a new step.
  const resumed = Boolean(resumeResult);
  useEffect(() => {
    if (open && live && !resumed) visitStep("checkout");
  }, [open, live, resumed]);

  // Booked seats are nobody's hold any more.
  useEffect(() => {
    if (!order?.orderId) return;
    forgetHeldSeats();
    forgetKeptSeats();
  }, [order]);

  const [selections, setSelections] = useState({});
  const [answers, setAnswers] = useState({});
  const [formCode, setFormCode] = useState("");
  // A ticket type's questions, by type id.
  const [questionsByType, setQuestionsByType] = useState({});
  const [ticketAnswers, setTicketAnswers] = useState({});
  const [regStatus, setRegStatus] = useState(null);
  const [doneTicketName, setDoneTicketName] = useState("");
  const [redirectUrl, setRedirectUrl] = useState(null);
  // The order waiting to be paid in the Payment step, and whether that payment is going through right now.
  const [payment, setPayment] = useState(null);
  const [paying, setPaying] = useState(false);
  // A payment made in this window that couldn't be turned into tickets yet: { paid, retry, used }.
  const [unsettled, setUnsettled] = useState(null);
  const unclear = Boolean(unsettled?.retry || resumeResult?.retry);
  useEffect(() => {
    unclearRef.current = unclear;
  }, [unclear]);

  useEffect(() => {
    if (redirectUrl) window.location.href = redirectUrl;
  }, [redirectUrl]);

  // The browser's Back button can bring this page back from Stripe exactly as it was left, mid-payment.
  useEffect(() => {
    const onShow = (e) => {
      if (!e.persisted) return;
      // A payment was under way: loading the page again asks what became of it.
      if (paymentInAddress()) {
        window.location.reload();
        return;
      }
      keepHoldRef.current = false;
      forgetKeptSeats();
      setRedirectUrl(null);
      setBusy(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    getUser().then((u) => {
      if (!alive || !u) return;
      setName((prev) => prev || u.name || "");
      setEmail((prev) => prev || u.email || "");
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const orderPlaces = placesByTicket({
    qty,
    ticket,
    lines: mixedLines,
    seatIds: seatSel?.seatIds,
    tickets: event?.tickets,
  });
  const typeIds = [...new Set(orderPlaces.map((p) => p.ticket.ticketTypeId).filter(Boolean))].join("|");
  useEffect(() => {
    if (!open || !typeIds) return undefined;
    let alive = true;
    const ids = typeIds.split("|");
    Promise.all(ids.map(getPublicTicketQuestions)).then((lists) => {
      if (alive) setQuestionsByType(Object.fromEntries(ids.map((id, i) => [id, lists[i] ?? []])));
    });
    return () => {
      alive = false;
    };
  }, [open, typeIds]);
  const questionsReady = !typeIds || typeIds.split("|").every((id) => questionsByType[id]);
  const ticketForms = questionForms(orderPlaces, questionsByType);
  const placeLabel = (place, placeTicket) =>
    [placeTicket.name, seatLine([seatSel?.seats?.[place]].filter(Boolean), seatSel?.sections)].filter(Boolean).join(" · ");

  const { member = null, can } = useCheckoutOffer(event?.id, open && live);
  const pricing = derivePricing({
    event,
    ticket,
    lines: mixedLines,
    expoOn,
    boothSel,
    qty,
    slotId,
    selections,
    purSelections,
    appliedDiscount,
    donationAmount,
    remaining,
    member,
  });
  const {
    lines,
    price,
    ticketId,
    ebReduction,
    effPrice,
    slotRequired,
    bookableSlots,
    selectedSlot,
    offerings,
    visiblePurs,
    addonUnit,
    discountEnabled,
    ticketCouponIds,
    discountAppliesTo,
    discountAmount,
    gCfg,
    isGroup,
    groupDiscount,
    donationOn,
    donCfg,
    total,
    isFree,
    orderLimit,
  } = pricing;

  // Not every payment account can charge a card in parts or take another currency.
  const plan = can?.plans === false ? null : pricing.plan;
  const currencies = can?.currencies === false ? [] : pricing.currencies;
  const partsOn = payInParts && Boolean(plan);
  const otherCurrency = partsOn ? null : currencies.find((c) => c.code === payCurrency) || null;

  // What the order goes by, and the one access code that opens every ticket in it.
  const orderName = lines ? linesName(lines) : ticket?.name || "";
  const lineIds = lines?.map((line) => line.ticketId);
  const accessCode = lines
    ? pageTickets?.map((t) => t.accessCode).find((code) => code && !accessProblem(event, lineIds, code)) ?? null
    : ticket?.accessCode ?? null;
  const codeProblem = lines ? accessProblem(event, lineIds, accessCode) : "";

  const requiresApproval = eventRequiresApproval(event);
  // A guest still asking to be approved gets no seats yet; they choose once they're in.
  const autoSeats = useAutoSeats({
    active:
      open &&
      byPrice &&
      autoOn &&
      step === "details" &&
      !baseTicket?.bundleId &&
      soldOnMap(event, baseTicket) &&
      !(requiresApproval && !approvedResume),
    event,
    ticket: baseTicket,
    qty,
    seatSel,
    setSeatSel,
    onGiveUp: (reason) => {
      toast.error(
        reason === "accessible"
          ? "Only accessible spaces are left for this ticket. Please choose on the map."
          : qty > 1
            ? `There aren't ${qty} seats together left for this ticket. Please choose on the map.`
            : "There are no seats left for this ticket. Please choose on the map.",
      );
      chooseOnMap();
    },
  });
  const standingLeft = autoSeats.standing?.zones.length ? autoSeats.standing.left : null;
  const maxQty = Math.min(pricing.maxQty, byPrice ? MAX_HELD_SEATS : Infinity, standingLeft ? standingLeft : Infinity);

  function chooseOnMap() {
    setAutoOn(false);
    setStep("seats");
  }

  const selectSingle = (o, optId) =>
    setSelections((s) => ({
      ...s,
      [o.id]: s[o.id] === optId && !o.required ? undefined : optId,
    }));
  const toggleMultiple = (offId, optId) =>
    setSelections((s) => {
      const arr = Array.isArray(s[offId]) ? s[offId] : [];
      return {
        ...s,
        [offId]: arr.includes(optId)
          ? arr.filter((x) => x !== optId)
          : [...arr, optId],
      };
    });
  const isChosen = (o, optId) =>
    o.selectionType === "single"
      ? selections[o.id] === optId
      : Array.isArray(selections[o.id]) && selections[o.id].includes(optId);

  const setAttendee = (i, field, value) =>
    setAttendees((prev) => {
      const next = [...prev];
      next[i] = { ...(next[i] || {}), [field]: value };
      return next;
    });

  // Back from Stripe without paying: the seats are still held, so the order picks up from them where this checkout can use them.
  const resumeSeats = () => {
    const kept = keptSeats(event?.id);
    if (!kept || expressOn || offMap || baseTicket?.bundleId || (requiresApproval && !approvedResume)) return;
    const { auto, ...sel } = kept;
    const sameTicket = String(sel.ticketId) === String(baseTicket?.id);
    if (byPrice && auto) {
      if (!sameTicket) return;
      setSeatSel(kept);
    } else if (byPrice) {
      setSeatSel(sel);
      setAutoOn(false);
      setStep("seats");
    } else if (seatMode === "map-first" ? entryStep === "seats" : seatsMoveTicket || (sameTicket && !(sel.lines?.length > 1))) {
      setSeatSel(sel);
    } else {
      return;
    }
    setQty(sel.seatIds.length);
  };

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    // A payment that isn't settled yet is still what this window shows, so it can't be paid for twice.
    if (open && !unsettled?.retry) {
      setPayment(null);
      setPaying(false);
      setUnsettled(null);
      // Closing let the last seats go.
      setSeatSel(null);
      setAutoOn(true);
      autoSeats.reset();
      if (resumeResult) {
        setStep(resumeResult.ok ? "done" : "error");
        setOrder(
          resumeResult.ok
            ? { orderId: resumeResult.orderId, sessionId: resumeResult.sessionId, seatLabel: resumeResult.seatLabel }
            : null,
        );
        setErrorMsg(resumeResult.ok ? "" : resumeResult.error || "Payment could not be completed.");
        setRetryStep(entryStep);
        setRegStatus(resumeResult.ok ? "Confirmed" : null);
        setDoneTicketName(resumeResult.ticket || "");
        setName(resumeResult.name || "");
        setEmail(resumeResult.email || "");
        setQty(resumeResult.quantity || 1);
        setBusy(false);
        setSelections({});
        setPurSelections({});
        setSlotId(null);
        setDiscountInput("");
        setAppliedDiscount(null);
        setDiscountBusy(false);
        setAnswers({});
        setFormCode("");
        setTicketAnswers({});
        setDonationAmount(0);
        setDonationCustom("");
        setAttendees([]);
        setExpressTicketId(null);
        setGateChecked(false);
        if (!resumeResult.ok && !resumeResult.paid && !resumeResult.retry) resumeSeats();
      } else {
        setStep(openPayment ? "pay" : entryStep);
        setQty(1);
        setName(approvedResume?.name || "");
        setEmail(approvedResume?.email || "");
        setOrder(null);
        setErrorMsg("");
        setBusy(false);
        setSelections({});
        setPurSelections({});
        setSlotId(null);
        setDiscountInput("");
        setAppliedDiscount(null);
        setDiscountBusy(false);
        setAnswers({});
        setFormCode("");
        setTicketAnswers({});
        setRegStatus(null);
        setDonationAmount(0);
        setDonationCustom("");
        setAttendees([]);
        setExpressTicketId(null);
        setGateChecked(false);
        if (openPayment) setPayment({ ...openPayment, from: entryStep, resumed: true });
        else resumeSeats();
      }
    }
  }

  const rsvpCfg = event.rsvp || {};
  const allowWaitlist = rsvpCfg.waitlist !== false;
  // An approved guest filled in the form when they asked for a place.
  const formDone = requiresApproval && Boolean(approvedResume);
  const regQuestions = formDone ? [] : questionsToAsk(event, answers);
  const needsCode = !formDone && Boolean(event.registrationForm?.needsCode);
  const setAnswer = (id) => (value) =>
    setAnswers((a) => ({ ...a, [id]: value }));

  const setTicketAnswer = (seat, qid) => (value) =>
    setTicketAnswers((a) => ({ ...a, [seatKey(seat, qid)]: value }));

  const persistTicketAnswers = async ({ registrationId = null, clientRef = null }) => {
    if (!live) return;
    // Saved a ticket type at a time; seatIndex is the place in the whole order, so two types never share one.
    await Promise.all(
      buildTicketAnswers(ticketForms, ticketAnswers).map((entry) =>
        saveTicketAnswers({
          eventId: event.id,
          ticketTypeId: entry.ticket.ticketTypeId,
          ticketRef: entry.ticket.id,
          registrationId,
          clientRef,
          answers: entry.answers,
        }),
      ),
    );
  };

  const inquiryQuestions =
    event.dietaryInquiry?.attach && Array.isArray(daConfig?.questions)
      ? daConfig.questions
      : [];
  const inquiryKey = (q) => `${DIETARY_ANSWER_PREFIX}${q.id}`;
  const toggleInquiryMulti = (q, label) =>
    setAnswers((a) => {
      const key = inquiryKey(q);
      const arr = Array.isArray(a[key]) ? a[key] : [];
      return {
        ...a,
        [key]: arr.includes(label)
          ? arr.filter((x) => x !== label)
          : [...arr, label],
      };
    });

  const buildRegistration = () => {
    const { dietary, accessibility, answers: bag } = splitRegistrationAnswers(
      regQuestions,
      answers,
    );
    return {
      eventId: event.id,
      formId: event.formId || null,
      name,
      email,
      partySize: qty,
      dietary,
      accessibility,
      answers: bag,
      formCode,
      requireApproval: requiresApproval,
      allowWaitlist,
      source: "Online",
      enforceCapacity: false,
    };
  };

  const doRegister = async () => {
    if (!live) {
      setRegStatus(requiresApproval ? "Pending" : "Confirmed");
      return null;
    }
    const res = await registerForEvent(buildRegistration());
    if (res.ok) setRegStatus(res.status);
    return res;
  };

  // `backTo` is the step "Try again" opens, so the buyer lands where the problem can be fixed.
  const fail = (message, backTo = expressOn ? "express" : "details") => {
    setBusy(false);
    setErrorMsg(message);
    setRetryStep(backTo);
    setStep("error");
  };

  const finishPreview = async () => {
    setDoneTicketName(orderName);
    await doRegister();
    setOrder({ orderId: null, preview: true });
    setStep("done");
  };

  const requestApproval = async () => {
    setBusy(true);
    const regRes = await doRegister();
    if (live && !regRes?.ok) {
      fail(regRes?.error || "We couldn't send your request. Nothing was saved, so please try again.");
      return;
    }
    await persistTicketAnswers({ registrationId: regRes?.registration?.id || null });
    setBusy(false);
    setOrder({ orderId: null, pending: true });
    setStep("done");
  };

  // The server prices the order, then books it if it's free, or opens a payment for the Payment step.
  // `onStripe` asks for Stripe's own page instead, for a buyer whose browser can't show the form; `from` is the step they came from.
  const placeOrder = async ({ express = false, onStripe = false, from = step } = {}) => {
    if (!live) {
      await finishPreview();
      return;
    }
    setBusy(true);
    const buyerEmail = express && !expressCfg.prefillSignedIn ? "" : email;
    // Never waited for: counting a visit must not hold up an order.
    visitStep("payment", buyerEmail);
    const clientRef = ticketForms.length ? crypto.randomUUID() : null;
    if (clientRef) await persistTicketAnswers({ clientRef });
    const seated = Boolean(seatSel?.seatIds?.length && seatSel.token);
    let held = seatSel;
    if (seated) {
      const extended = await holdSeats(event.id, seatSel.seatIds, seatSel.token, 40);
      if (!extended?.ok) {
        await releaseSeats(event.id, seatSel.token);
        setSeatSel(null);
        fail(
          seatSel.auto
            ? "Your seats were taken while you were deciding. Try again and we'll find you new ones."
            : "Your seats were taken while you were deciding. Please pick again.",
          seatSel.auto ? "details" : "seats",
        );
        return;
      }
      held = { ...seatSel, expiresAt: extended.expiresAt };
      setSeatSel(held);
    }
    if (boothSel?.boothIds?.length && boothSel.token) {
      const extended = await holdBooths(event.id, boothSel.boothIds, boothSel.token, 40);
      if (!extended?.ok) {
        setBoothSel(null);
        fail("Your booths were taken while you were deciding. Please pick again.", "booths");
        return;
      }
    }
    const buyerName = express && !expressCfg.prefillSignedIn ? "" : name;
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          ticketId: ticket?.id ?? null,
          quantity: qty,
          shownTotal: total,
          payInParts: !express && partsOn,
          payCurrency: express ? null : otherCurrency?.code || null,
          name: buyerName,
          email: buyerEmail,
          express,
          inPage: !onStripe,
          termsAcceptedAt: acceptedAtRef.current,
          selections: buildSelections(offerings, selections),
          purchasables: buildPurchasableSelections(visiblePurs, purSelections),
          slotId: selectedSlot?.id ?? null,
          lineToken: lineToken(),
          discountCode: discountAmount > 0 ? appliedDiscount.code : null,
          affiliateRef: readRef(event.id),
          donation: donationAmount,
          attendees: buildAttendees(isGroup, qty, attendees),
          bundleId: ticket?.bundleId ?? null,
          accessCode,
          answers,
          formCode,
          clientRef,
          seatToken: seated ? seatSel.token : null,
          seatTickets: seated ? seatSel.seatTickets ?? null : null,
          boothToken: boothSel?.token ?? null,
          // No query or #anchor: Stripe appends ?session_id=, which after a '#' never reaches the page.
          // Only the main event page confirms a payment, so the packages page returns there.
          returnUrl: `${window.location.origin}${window.location.pathname.replace(/\/packages\/?$/, "")}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.payment) {
        setBusy(false);
        setPayment({ ...data.payment, paypal: data.paypal || null, express, from, held: seated ? held : null, askName: express && !buyerName, nameOptional: !expressCfg.collectName });
        setStep("pay");
        return;
      }
      if (res.ok && data.url) {
        keepHoldRef.current = true;
        if (seated) keepSeats(event.id, held);
        setRedirectUrl(data.url);
        return;
      }
      if (res.ok && data.pending) {
        setBusy(false);
        setRegStatus("Pending");
        setOrder({ orderId: null, pending: true, message: data.message });
        setStep("done");
        return;
      }
      if (res.ok && data.free) {
        keepHoldRef.current = true;
        setBusy(false);
        setDoneTicketName(orderName);
        setRegStatus(data.status);
        setOrder({ orderId: data.orderId, free: true });
        setStep("done");
        onPurchased?.(data);
        return;
      }
      const refused = seated && refusedSeats(res.status, data.error, { countOnMap: seatMode === "map-first" });
      // Seats picked for the buyer are picked again; a lost hold means choosing again too.
      if (refused && (seatSel.auto || /\bhold\b/i.test(data.error))) {
        await releaseSeats(event.id, seatSel.token);
        setSeatSel(null);
      }
      fail(
        data.error || "Something went wrong starting checkout.",
        seatSel?.standing || (refused && !seatSel.auto) ? "seats" : undefined,
      );
    } catch {
      fail("We couldn't reach the server. Check your connection and try again.");
    }
  };

  const leavePayment = () => {
    dropPaymentFromAddress();
    forgetKeptSeats();
    setPayment(null);
    setStep(payment.from);
  };

  const payOnStripe = () => {
    setPayment(null);
    placeOrder({ express: payment.express, onStripe: true, from: payment.from });
  };

  // An order can be paid with its card form or with PayPal beside it; the handlers below are told which one was `used`.
  const instead = (used) => (used === payment ? payment.paypal : payment);

  // Cash App opens in its own app on a phone and comes back to this address.
  const leaveForPayment = (used) => {
    if (payment.held) keepSeats(event.id, payment.held);
    keepPaymentInAddress(used);
  };

  // Runs when the buyer presses Pay. From here the seats stay held, as a method like Klarna leaves this page and comes back.
  const startPayment = async ({ name: typedName }, used) => {
    // Square and PayPal get the name together with the payment.
    if (typedName && !used.provider) {
      const problem = await saveBuyerName(used, typedName);
      if (problem) return problem;
    }
    setPaying(true);
    keepHoldRef.current = true;
    leaveForPayment(used);
    return "";
  };

  const releasePayment = () => {
    setPaying(false);
    keepHoldRef.current = false;
    forgetKeptSeats();
    dropPaymentFromAddress();
  };

  // Only a declined card is certain to be unpaid; after a lost connection the server knows. True once this form is done with.
  const failPayment = async ({ declined }, used) => {
    const result = await afterFailure(used, { declined, instead: instead(used) });
    if (result) {
      settlePayment(result, used);
      return true;
    }
    releasePayment();
    return false;
  };

  // The provider took the payment; the server confirms it and books the tickets.
  const finishPayment = async (used) => settlePayment(await verifyPayment(used.sessionId, used.pay, { instead: instead(used) }), used);

  const settlePayment = (result, asked) => {
    const used = { ...asked, ...result.used };
    setPaying(false);
    // The same rule as a return from Stripe's page: only an unsettled payment stays in the address.
    if (!result.retry) dropPaymentFromAddress();
    if (result.ok) {
      setUnsettled(null);
      setPayment(null);
      setDoneTicketName(result.ticket || orderName);
      setName(result.name || name);
      setEmail(result.email || email);
      setRegStatus("Confirmed");
      if (payment.resumed) setQty(result.quantity || 1);
      setOrder({ orderId: result.orderId, sessionId: used.sessionId, seatLabel: result.seatLabel });
      setStep("done");
      onPurchased?.(result);
      return;
    }
    if (result.paid || result.retry) {
      setUnsettled({ paid: Boolean(result.paid), retry: Boolean(result.retry), used });
      fail(result.error || "We're still confirming your payment.");
      return;
    }
    // Not charged: this payment is over, so trying again opens a new one.
    releasePayment();
    setUnsettled(null);
    setPayment(null);
    fail(result.error || "Your payment didn't go through, so you haven't been charged.", payment.from);
  };

  const expressMaxQty = Math.min(maxQty, expressQtyCap(event, ticketId));
  const expressGate = activePurchaseDisclaimer(event, { isFree: false });
  const pickExpressTicket = (id) => {
    setExpressTicketId(id);
    setQty(1);
  };
  const leaveExpress = () => setStep(defaultEntryStep);

  // Click two: straight to Stripe, unless this ticket turns out to need answers the sheet can't take.
  const expressPay = () => {
    const needsMore =
      isFree ||
      isGroup ||
      ticketForms.some((form) => form.questions.some((q) => q.required)) ||
      inquiryQuestions.some((q) => q.required);
    if (needsMore) {
      toast.message("This ticket needs a few details first.");
      leaveExpress();
      return;
    }
    if (expressGate?.requireCheck && !gateChecked) return;
    acceptedAtRef.current = expressGate ? new Date().toISOString() : null;
    placeOrder({ express: true });
  };

  const validateDetails = () =>
    validateCheckoutDetails({
      name,
      email,
      qty,
      donationError: donationOn ? donationProblem(event, donationAmount) : "",
      slotRequired,
      bookableSlots,
      selectedSlot,
      isGroup,
      attendees,
      offerings,
      selections,
      needsCode,
      formCode,
      regQuestions,
      answers,
      inquiryQuestions,
      inquiryKey,
      ticketForms,
      ticketAnswers,
    });

  // The organiser's purchase disclaimer, shown inline above the final button.
  const gateCfg = activePurchaseDisclaimer(event, {
    isFree: isFree || (requiresApproval && !approvedResume),
  });
  const hasAddons = visiblePurs.length > 0;
  const seatsAfterDetails = seatingOn && seatMode === "type-first" && soldOnMap(event, ticket);
  // The terms get a final Review step of their own, so no screen asks for extras, totals and terms at once.
  const reviewOn = !!gateCfg || (!expressOn && !(requiresApproval && !approvedResume) && (Boolean(plan) || currencies.length > 0));
  const gateReady = !gateCfg || !gateCfg.requireCheck || gateChecked;

  const proceed = () => {
    if (!gateReady) {
      toast.error("Please accept the conditions to continue.");
      return;
    }
    acceptedAtRef.current = gateCfg ? new Date().toISOString() : null;
    dispatchOrder();
  };

  const dispatchOrder = () => {
    if (requiresApproval && !approvedResume) {
      requestApproval();
    } else if (!isFree && event.payments?.enabled === false) {
      toast.error("Online payments are currently disabled for this event.");
    } else {
      placeOrder();
    }
  };

  const submitDetails = () => {
    if (autoSeats.pending || autoSeats.failed) {
      toast.error("Your seats aren't ready yet.");
      return;
    }
    if (standingLeft !== null && qty > standingLeft) {
      toast.error(
        standingLeft > 0
          ? `Only ${standingLeft} standing place${standingLeft === 1 ? " is" : "s are"} left for this ticket.`
          : "The standing places for this ticket are sold out.",
      );
      return;
    }
    if (!validateDetails()) return;
    if (seatsAfterDetails) {
      if (seatSel?.standing && seatSel.standing.qty !== qty) setSeatSel(null);
      setStep("seats");
      return;
    }
    if (hasAddons) {
      setStep("addons");
      return;
    }
    if (reviewOn) {
      setStep("review");
      return;
    }
    proceed();
  };

  const confirmBooths = () => {
    if (!boothSel?.boothIds?.length) {
      toast.error("Pick your stand to continue.");
      return;
    }
    if (!boothSel.ticketId) {
      toast.error(
        boothSel.pricing === "direct"
          ? "Exhibitor space isn't on sale for this event yet."
          : "That booth isn't on sale for this event.",
      );
      return;
    }
    setStep("details");
  };

  const confirmSeats = () => {
    const chosen = seatSel?.standing?.qty || seatSel?.seatIds?.length || 0;
    if (chosen === 0) {
      toast.error("Choose your places to continue.");
      return;
    }
    if (seatMode === "map-first" && !seatSel?.ticketId) {
      toast.error("That section isn't on sale for this event.");
      return;
    }
    if (codeProblem) {
      toast.error(codeProblem);
      return;
    }
    if (seatMode === "map-first") {
      setStep("details");
      return;
    }
    if (chosen !== qty) {
      toast.error(`Pick ${qty} seat${qty > 1 ? "s" : ""} to match your order.`);
      return;
    }
    // The ticket they moved to can ask questions of its own, and those come before the seats.
    if (ticketMoved && !(questionsReady && validateDetails())) {
      setStep("details");
      return;
    }
    if (hasAddons) {
      setStep("addons");
      return;
    }
    if (reviewOn) {
      setStep("review");
      return;
    }
    proceed();
  };

  const confirmAddons = () => {
    const missingReq = visiblePurs.find((p) => {
      if (!p.required) return false;
      const v = purSelections[p.id];
      return typeof v === "number" ? v <= 0 : !v;
    });
    if (missingReq) {
      toast.error(`Please add ${missingReq.name}.`);
      return;
    }
    if (reviewOn) {
      setStep("review");
      return;
    }
    proceed();
  };

  const togglePurchasable = (id) =>
    setPurSelections((s) => ({ ...s, [id]: !s[id] }));
  const setPurchasableQty = (id, value) =>
    setPurSelections((s) => ({ ...s, [id]: Math.max(0, Number(value) || 0) }));

  // The basket as text, so a code is only looked up again when something that decides it has changed.
  const basketKey = JSON.stringify(
    lines
      ? { lines: lines.map(({ ticketId: id, qty: count, unit }) => ({ ticketId: id, qty: count, unit })), addonUnit }
      : { ticketId, qty, base: discountBase({ price: effPrice, qty, addonUnit }, discountAppliesTo) },
  );

  // A code is resolved against the tickets in the basket: scoping lives on the ticket, and quantity/time rules are evaluated server-side.
  const resolveDiscount = useCallback(
    (code) => {
      if (!live)
        return Promise.resolve({
          ok: true,
          id: "preview",
          code: code.toUpperCase(),
          discountType: "percent",
          value: 10,
          applyPer: "order",
          maxDiscount: null,
        });
      return validateEventDiscount(event.id, code, JSON.parse(basketKey));
    },
    [live, event.id, basketKey],
  );

  const applyDiscount = async () => {
    const code = discountInput.trim();
    if (!code) return;
    setDiscountBusy(true);
    const res = await resolveDiscount(code);
    setDiscountBusy(false);
    if (res.ok) {
      setAppliedDiscount(res);
      toast.success(`Code ${res.code} applied.`);
    } else {
      setAppliedDiscount(null);
      toast.error(discountReasonMessage(res.reason));
    }
  };
  const removeDiscount = () => {
    setAppliedDiscount(null);
    setDiscountInput("");
  };

  // Re-resolve an applied code whenever the basket changes. Quantity tiers and
  // time windows are evaluated server-side, so nudging the quantity from 2 to 4
  // can change WHICH rule wins — and a code valid on one ticket may not be on
  // another. Short debounce so dragging the quantity stepper isn't chatty.
  const appliedCode = appliedDiscount?.code || "";
  const couponCount = ticketCouponIds.length;
  useEffect(() => {
    if (!appliedCode || !live) return undefined;
    let alive = true;
    const t = setTimeout(async () => {
      // Ticket accepts no codes at all — drop the held code.
      if (!couponCount) {
        if (!alive) return;
        setAppliedDiscount(null);
        setDiscountInput("");
        return;
      }
      const res = await resolveDiscount(appliedCode);
      if (!alive) return;
      if (res.ok) {
        setAppliedDiscount(res);
      } else {
        setAppliedDiscount(null);
        setDiscountInput("");
        toast.error(discountReasonMessage(res.reason));
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // resolveDiscount captures ticketId/qty/base; re-running on those is the point.
  }, [appliedCode, live, couponCount, resolveDiscount, ticketId, qty]);

  const headerLabel =
    step === "done"
      ? regStatus === "Pending"
        ? "Registration received"
        : regStatus === "Waitlisted"
          ? "You're on the waitlist"
          : "Order confirmed"
      : step === "error"
        ? "Checkout"
        : step === "express"
          ? EXPRESS_NAME
        : step === "addons"
          ? "Add-ons"
          : step === "pay"
            ? "Payment"
          : step === "review"
            ? isFree || (requiresApproval && !approvedResume)
              ? "Review"
              : "Review & pay"
            : "Get Tickets";

  // The in-dialog route for this event, ending in the hand-off (Stripe, approval or free confirm).
  const flowSteps = [
    ...(seatingOn && seatMode === "map-first" && !offMap && !(byPrice && autoOn) ? [{ id: "seats", label: "Seats" }] : []),
    ...(expoOn ? [{ id: "booths", label: "Booth" }] : []),
    { id: "details", label: "Details" },
    ...(seatsAfterDetails ? [{ id: "seats", label: "Seats" }] : []),
    ...(hasAddons ? [{ id: "addons", label: "Add-ons" }] : []),
    ...(reviewOn ? [{ id: "review", label: "Review" }] : []),
    {
      id: "pay",
      label: requiresApproval && !approvedResume ? "Request" : isFree ? "Confirm" : "Payment",
    },
  ];

  // What a seat can't be sold under: tickets still waiting for their access code, and in a price level the ones that have sold out.
  const closedTicketIds = [
    ...[...gatedTicketIds(event)].filter((id) => !pageTickets?.some((t) => String(t.id) === id && t.accessCode)),
    ...(eventLevels(seating).length ? (pageTickets || []).filter((t) => t.soldOut && t.id != null).map((t) => String(t.id)) : []),
    // Moving to another ticket on the map only opens the ones this page is selling.
    ...(seatMode === "type-first"
      ? (event?.tickets || [])
          .map((t) => String(t.id))
          .filter((id) => id !== String(baseTicket?.id) && !pageTickets?.some((t) => String(t.id) === id && !t.soldOut))
      : []),
  ];

  return {
    seating,
    seatMode,
    startTicket: baseTicket,
    seatsMoveTicket,
    closedTicketIds,
    byPrice,
    autoSeats,
    retryAutoSeats: autoSeats.reset,
    seatsPending: autoSeats.pending || autoSeats.failed,
    chooseOnMap,
    flowSteps,
    seatSel,
    setSeatSel,
    expo,
    boothSel,
    setBoothSel,
    ticket,
    ticketId,
    step,
    setStep,
    qty,
    setQty,
    slotId,
    setSlotId,
    purSelections,
    discountInput,
    setDiscountInput,
    appliedDiscount,
    discountBusy,
    donationAmount,
    setDonationAmount,
    donationCustom,
    setDonationCustom,
    attendees,
    setAttendee,
    name,
    setName,
    email,
    setEmail,
    busy,
    money: eventMoney(event),
    quote: pricing.quote,
    member,
    plan,
    payInParts: partsOn,
    setPayInParts,
    currencies,
    payCurrency: otherCurrency?.code || null,
    setPayCurrency,
    charge: otherCurrency,
    minQty: ticketMinimum(ruledTicket),
    order,
    errorMsg,
    retryStep,
    payment,
    paying,
    leaveForPayment,
    startPayment,
    finishPayment,
    failPayment,
    payOnStripe,
    leavePayment,
    // A payment that may have gone through: the error step must never offer to pay again.
    paymentIssue: unsettled || (resumeResult && !resumeResult.ok && (resumeResult.paid || resumeResult.retry) ? resumeResult : null),
    recheckPayment: unsettled ? () => finishPayment(unsettled.used) : onRecheckPayment,
    selections,
    answers,
    setAnswer,
    lines,
    ticketForms,
    placeLabel,
    ticketAnswers,
    setTicketAnswer,
    regStatus,
    doneTicketName,
    price,
    ebReduction,
    effPrice,
    bookableSlots,
    selectedSlot,
    offerings,
    visiblePurs,
    addonUnit,
    discountEnabled,
    discountAmount,
    gCfg,
    isGroup,
    groupDiscount,
    donationOn,
    donCfg,
    total,
    isFree,
    maxQty,
    orderLimit,
    requiresApproval,
    approvedResume,
    needsCode,
    formCode,
    setFormCode,
    regQuestions,
    inquiryQuestions,
    inquiryKey,
    toggleInquiryMulti,
    selectSingle,
    toggleMultiple,
    isChosen,
    submitDetails,
    confirmBooths,
    confirmSeats,
    confirmAddons,
    togglePurchasable,
    setPurchasableQty,
    applyDiscount,
    removeDiscount,
    headerLabel,
    disclaimerSlot,
    gateCfg,
    gateReady,
    hasAddons,
    reviewOn,
    confirmReview: proceed,
    detailsContinues: seatsAfterDetails || hasAddons || reviewOn,
    expressCfg,
    expressOptions,
    setExpressTicketId: pickExpressTicket,
    expressMaxQty,
    expressGate,
    gateChecked,
    setGateChecked,
    expressClickCount: expressClicks(event),
    expressPayerEmail: expressCfg.prefillSignedIn ? email : "",
    expressPay,
    leaveExpress,
  };
}
