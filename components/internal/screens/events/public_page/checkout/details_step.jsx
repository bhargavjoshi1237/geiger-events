"use client";

import { CheckCircle2, ChevronRight, Loader2, Lock } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";

import { orderLimitMessage } from "@/lib/events/group";

import { SlotPicker } from "../../ticket_addons_step";
import { QuestionList } from "../rsvp/question_list";
import { QtyStepper } from "./qty_stepper";
import { SeatSummary } from "./seat_summary";
import { DetailsTotals } from "./order_totals";
import {
  DietaryInquiry,
  TicketQuestions,
} from "./question_fields";
import {
  OfferingsPicker,
  GroupAttendees,
  DonationField,
  DiscountField,
} from "./purchase_fields";

export function DetailsStep({ event, checkout, accent, accentStyle, daConfig }) {
  const {
    approvedResume,
    ticket,
    isFree,
    price,
    qty,
    setQty,
    minQty,
    maxQty,
    orderLimit,
    bookableSlots,
    ticketId,
    slotId,
    setSlotId,
    offerings,
    isChosen,
    selectSingle,
    toggleMultiple,
    name,
    setName,
    email,
    setEmail,
    needsCode,
    formCode,
    setFormCode,
    regQuestions,
    answers,
    setAnswer,
    inquiryQuestions,
    inquiryKey,
    toggleInquiryMulti,
    lines,
    ticketForms,
    placeLabel,
    ticketAnswers,
    setTicketAnswer,
    isGroup,
    gCfg,
    attendees,
    setAttendee,
    donationOn,
    donCfg,
    donationAmount,
    setDonationAmount,
    donationCustom,
    setDonationCustom,
    discountEnabled,
    appliedDiscount,
    removeDiscount,
    discountInput,
    setDiscountInput,
    applyDiscount,
    discountBusy,
    busy,
    money,
    submitDetails,
    detailsContinues,
    requiresApproval,
  } = checkout;

  // Places or booths chosen on a map set the quantity; changing it here would charge for a different number.
  const { seatSel } = checkout;
  const spotsPicked =
    (checkout.seatMode === "map-first" && !seatSel?.auto && (seatSel?.seatIds?.length > 0 || !!seatSel?.standing)) ||
    checkout.boothSel?.boothIds?.length > 0;

  // Dividers only sit between blocks that render — the totals carry their own top border.
  const summaryNote = checkout.disclaimerSlot("checkout-summary");
  const afterSlots =
    offerings.length > 0 || donationOn || discountEnabled || !!summaryNote;
  const hasExtras = bookableSlots.length > 0 || afterSlots;

  return (
    <div className="grid gap-4">
      {approvedResume ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <p className="text-sm text-foreground">
            You&apos;re approved for{" "}
            <span className="font-medium">{event.name}</span> — complete your
            ticket below to secure your spot.
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="grid gap-4 content-start">
          {/* A mixed order lists its tickets with their seats, just below. */}
          {lines ? null : (
            <div className="flex items-center justify-between rounded-xl border border-border bg-surface-card px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {ticket?.name || "General Admission"}
                </p>
                {ticket?.note ? (
                  <p className="text-xs text-text-secondary">{ticket.note}</p>
                ) : null}
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                {price > 0 ? money(price) : "Free"}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted-foreground">Quantity</span>
            {spotsPicked ? (
              <span className="text-sm font-semibold tabular-nums text-foreground">{qty}</span>
            ) : (
              <QtyStepper qty={qty} setQty={setQty} min={minQty} max={maxQty} accent={accent} />
            )}
          </div>
          {!spotsPicked && qty >= orderLimit ? (
            <p className="-mt-2 text-right text-xs text-text-tertiary">{orderLimitMessage(orderLimit)}</p>
          ) : null}
          <SeatSummary checkout={checkout} />
          {hasExtras ? <div className="border-t border-border" /> : null}

          {bookableSlots.length ? (
            <>
              <SlotPicker
                slots={bookableSlots}
                slotsSold={event.slotsSold || {}}
                ticketId={ticketId}
                qty={qty}
                selectedId={slotId}
                onSelect={setSlotId}
                accent={accent}
                money={money}
                label={event.slotBooking?.label}
              />
              {afterSlots ? <div className="border-t border-border" /> : null}
            </>
          ) : null}

          <OfferingsPicker
            offerings={offerings}
            isChosen={isChosen}
            selectSingle={selectSingle}
            toggleMultiple={toggleMultiple}
            accent={accent}
            money={money}
          />

          {donationOn ? (
            <DonationField
              donCfg={donCfg}
              donationAmount={donationAmount}
              setDonationAmount={setDonationAmount}
              donationCustom={donationCustom}
              setDonationCustom={setDonationCustom}
              accent={accent}
              money={money}
            />
          ) : null}

          {discountEnabled ? (
            <DiscountField
              appliedDiscount={appliedDiscount}
              removeDiscount={removeDiscount}
              discountInput={discountInput}
              setDiscountInput={setDiscountInput}
              applyDiscount={applyDiscount}
              discountBusy={discountBusy}
            />
          ) : null}

          {summaryNote}

          <DetailsTotals event={event} checkout={checkout} />
        </div>

        <div className="grid gap-4 content-start md:border-l md:border-border md:pl-6">
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <label htmlFor="checkout-name" className="text-sm font-medium text-muted-foreground">
                Full name
              </label>
              <Input
                id="checkout-name"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jordan Lee"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="checkout-email" className="text-sm font-medium text-muted-foreground">
                Email
              </label>
              <Input
                id="checkout-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            {needsCode ? (
              <div className="space-y-1.5">
                <label htmlFor="checkout-code" className="text-sm font-medium text-muted-foreground">
                  Registration code
                </label>
                <Input
                  id="checkout-code"
                  autoComplete="off"
                  maxLength={80}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                />
                <p className="text-xs text-text-secondary">The organizer gives this to people who can register.</p>
              </div>
            ) : null}

            <QuestionList questions={regQuestions} answers={answers} setAnswer={setAnswer} />

            <DietaryInquiry
              questions={inquiryQuestions}
              daConfig={daConfig}
              answers={answers}
              inquiryKey={inquiryKey}
              setAnswer={setAnswer}
              toggleInquiryMulti={toggleInquiryMulti}
              accent={accent}
            />
          </div>

          <TicketQuestions
            forms={ticketForms}
            qty={qty}
            labelOf={lines ? placeLabel : null}
            ticketAnswers={ticketAnswers}
            setTicketAnswer={setTicketAnswer}
          />

          {isGroup ? (
            <GroupAttendees
              qty={qty}
              gCfg={gCfg}
              attendees={attendees}
              setAttendee={setAttendee}
            />
          ) : null}

          <Button
            style={accentStyle}
            className="w-full hover:opacity-90"
            disabled={busy || checkout.seatsPending}
            onClick={submitDetails}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : detailsContinues ? (
              <>
                Continue <ChevronRight className="h-4 w-4" />
              </>
            ) : requiresApproval && !approvedResume ? (
              "Request to register"
            ) : isFree ? (
              "Complete registration"
            ) : (
              <>
                Continue To Payment <ChevronRight className="h-4 w-4" />
              </>
            )}
          </Button>

          {checkout.disclaimerSlot("checkout-pay")}

          {!isFree &&
          !(requiresApproval && !approvedResume) &&
          !detailsContinues ? (
            <p className="flex items-center justify-center gap-1.5 text-xs text-text-tertiary">
              <Lock className="h-3 w-3" /> Payments are securely processed by Stripe.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
