import {
  slotBookingEnabled,
  slotBookingRequired,
  eventSlots,
} from "@/lib/events/slots";
import {
  hasPurchasables,
  visiblePurchasables,
  purchasablesUnitTotal,
  ticketOfferings,
} from "@/lib/events/purchasables";
import { lineCouponIds, linesDiscount, priceLines } from "@/lib/events/line_pricing";
import { orderLimit } from "@/lib/events/sale_checks";
import { discountBase } from "@/lib/supabase/discounts";
import { discountAmountFor, ticketDiscountIds } from "@/lib/events/discount_rules";
import { buyerCurrencies, convertMinor, eventCurrency } from "@/lib/events/currencies";
import { earlybirdEnabled, earlybirdReduction, earlybirdTakesCodes } from "@/lib/events/earlybird";
import { planFor } from "@/lib/events/payment_plan";
import { buildQuote, major } from "@/lib/events/quote";
import { ticketMinimum } from "@/lib/events/ticket_rules";
import { donationEnabled, donationConfig } from "@/lib/events/donation";
import {
  groupPurchaseEnabled,
  groupConfig,
  groupAllowsTicket,
  groupDiscountAmount,
} from "@/lib/events/group";
import { ticketAvailable } from "@/lib/events/reserved";
import { ticketReleaseAvailable } from "@/lib/events/ticket_releases";

const optionPrice = (offering, id) => {
  const opt = offering.options.find((x) => x.id === id);
  return opt ? Number(opt.price) || 0 : 0;
};

// `lines` is what an order mixing ticket types holds: [{ ticketId, name, qty, price, seatIds }]. With one line or none, `ticket` is the whole order.
// The server's priceCheckout has to reach the same total.
export function derivePricing({
  event,
  ticket,
  lines = null,
  expoOn,
  boothSel,
  qty: ticketQty,
  slotId,
  selections,
  purSelections,
  appliedDiscount,
  donationAmount,
  remaining,
  member = null,
}) {
  const mixed = lines?.length > 1 ? priceLines(event, lines) : null;
  const ticketIds = mixed?.lines.map((line) => line.ticketId);
  const qty = mixed ? mixed.qty : ticketQty;

  // The event's own list has the price as it is right now; the page's copy of the ticket may be older.
  const ownTicket = (event.tickets || []).find((t) => ticket?.id != null && !ticket.bundleId && String(t.id) === String(ticket.id));
  const ticketPrice =
    expoOn && boothSel?.pricing === "direct" && boothSel.boothIds?.length
      ? boothSel.price
      : Number(ownTicket?.price ?? ticket?.price) || 0;
  const ticketId = ticket?.id != null ? String(ticket.id) : null;
  const isBundle = !mixed && !!ticket?.bundleId;

  // On a mixed order these three are averages for display; the money comes from `mixed.ticketSubtotal`.
  const price = mixed ? mixed.price : ticketPrice;
  const ebOn = !isBundle && earlybirdEnabled(event);
  const ebReduction = mixed ? mixed.earlybird / qty : ebOn ? earlybirdReduction(event, price) : 0;
  const effPrice = mixed ? mixed.unitPrice : Math.max(0, price - ebReduction);

  const slotBookingOn = slotBookingEnabled(event);
  const slotRequired = slotBookingRequired(event);
  const bookableSlots = slotBookingOn
    ? eventSlots(event, { ticketId: ticketId ?? undefined, ticketIds }).filter((s) => s.enabled !== false)
    : [];
  const selectedSlot = bookableSlots.find((s) => s.id === slotId) || null;
  const slotDelta = selectedSlot ? Number(selectedSlot.priceDelta) || 0 : 0;

  const usePurchasables = hasPurchasables(event);

  const offerings = usePurchasables
    ? []
    : ticketOfferings(event, mixed ? mixed.lines.map((line) => line.name) : [ticket?.name]);

  const offeringsUnit = offerings.reduce((sum, o) => {
    const sel = selections[o.id];
    if (o.selectionType === "single") return sum + (sel ? optionPrice(o, sel) : 0);
    const arr = Array.isArray(sel) ? sel : [];
    return sum + arr.reduce((s, id) => s + optionPrice(o, id), 0);
  }, 0);

  const purSelectedIds = Object.entries(purSelections)
    .filter(([, v]) => (typeof v === "number" ? v > 0 : !!v))
    .map(([k]) => k);
  const visiblePurs = usePurchasables
    ? visiblePurchasables(event, {
        slot: selectedSlot,
        ticketId,
        ticketIds,
        qty,
        isMember: Boolean(member),
        selectedIds: purSelectedIds,
      })
    : [];
  const purUnit = purchasablesUnitTotal(visiblePurs, purSelections);

  const addonUnit = offeringsUnit + purUnit + slotDelta;
  const ticketSubtotal = mixed ? mixed.ticketSubtotal : Math.round(effPrice * qty * 100) / 100;

  // A code is offered on a ticket only when that ticket lists at least one
  // coupon — codes are attached per ticket, never to the event as a whole.
  const ticketCouponIds = mixed ? lineCouponIds(event, mixed.lines) : ticketDiscountIds(ticket);
  const discountEnabled =
    !isBundle &&
    event.discountSettings?.enabled !== false &&
    ticketCouponIds.length > 0;
  const discountAppliesTo = event.discountSettings?.appliesTo || "order";
  // A code left over from a previous ticket must not keep discounting, so it counts only while these tickets accept codes.
  const codeOn = Boolean(appliedDiscount) && discountEnabled && earlybirdTakesCodes(event);
  const discountAmount = !codeOn
    ? 0
    : mixed
      ? linesDiscount(event, appliedDiscount, { lines: mixed.lines, addonUnit })
      : discountAmountFor(appliedDiscount, {
          base: discountBase({ price: effPrice, qty, addonUnit }, discountAppliesTo),
          qty,
          maxDiscount: appliedDiscount.maxDiscount ?? null,
        });

  const groupOn = !isBundle && !mixed && groupPurchaseEnabled(event) && groupAllowsTicket(event, ticketId);
  const gCfg = groupConfig(event);
  const isGroup = groupOn && qty >= gCfg.minSeats;
  const groupDiscount = isGroup ? groupDiscountAmount(event, effPrice * qty) : 0;

  const donationOn = !isBundle && donationEnabled(event);
  const donCfg = donationConfig(event);

  const quote = buildQuote(event, {
    currency: eventCurrency(event),
    ticketSubtotal,
    addonUnit,
    qty,
    codeAmount: discountAmount,
    groupAmount: groupDiscount,
    donation: donationAmount,
    member,
  });
  const total = major(quote, quote.total);
  const isFree = total === 0;
  const hardMax = isBundle ? 10 : orderLimit(event, ticketIds || [ticketId]);
  const availCap = ticketAvailable(event, { id: ticketId, qty: ticket?.qty }, event.ticketSold || {});
  // Batched releases narrow the cap to the unlocked tranches.
  const releaseCap = ticket?.releaseState?.hasReleases
    ? ticketReleaseAvailable(
        ticket,
        {
          sold: Number(event.ticketSold?.[ticketId]) || 0,
          soldOutAtMap: event.releaseSoldOutAt || {},
          reserved: 0,
          now: new Date(),
        },
      )
    : Infinity;
  // A mixed order's size is the seats picked, so one ticket's stock doesn't cap it; the server checks each line's.
  const maxQty = Math.min(
    Math.max(1, remaining || 1),
    !mixed && Number.isFinite(availCap) ? Math.max(1, availCap) : hardMax,
    !mixed && Number.isFinite(releaseCap) ? Math.max(1, releaseCap) : hardMax,
    hardMax,
  );

  return {
    lines: mixed ? mixed.lines : null,
    ticketSubtotal,
    price,
    ticketId,
    isBundle,
    ebReduction,
    effPrice,
    slotRequired,
    bookableSlots,
    selectedSlot,
    usePurchasables,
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
    quote,
    plan: isGroup ? null : planFor(event, quote.total),
    currencies: isFree ? [] : buyerCurrencies(event).map((c) => ({ ...c, amount: convertMinor(quote.total, quote.currency, c) })),
    total,
    isFree,
    minQty: isBundle ? 1 : ticketMinimum(ownTicket),
    maxQty,
    orderLimit: hardMax,
  };
}
