"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Armchair, Hand, Loader2, Lock, MousePointer2, RefreshCw, Rows3, Tags, X } from "lucide-react";

import { Button } from "@geiger/ui";
import { SectionCard, SegmentedTabs } from "@/components/internal/shared/screen_kit";
import { OrderDetailDrawer } from "@/components/internal/screens/orders/order_detail_drawer";
import { getOrder } from "@/lib/supabase/orders";

import { nextColor } from "./colors";
import { GiveDialog } from "./give_dialog";
import { HoldsPanel } from "./holds_panel";
import { KindDialog, Swatch } from "./kind_dialog";
import { LevelsPanel } from "./levels_panel";
import { OfficePanel } from "./office_panel";
import { SeatMap } from "./seat_map";
import { SeatSheet } from "./seat_sheet";
import { STATUS_WORDS, isFree, personOf, seatFacts, seatsWord } from "./seat_state";
import { SectionsMenu } from "./sections_menu";
import { addSeats, buildSeatIndex, describeChoice, seatName, toggleSeats, wholeRows } from "./selection";
import { emailTickets } from "./tickets_email";
import { useMapLook } from "./use_map_look";
import { useSeatActions } from "./use_seat_actions";

const MODES = [
  { value: "levels", label: "Price levels", icon: Tags },
  { value: "holds", label: "Holds", icon: Lock },
  { value: "office", label: "Box office", icon: Armchair },
];

const TOOLS = [
  { value: "select", label: "Select", icon: MousePointer2 },
  { value: "move", label: "Move", icon: Hand },
];

const NOBODY = new Set();

// What the pointer does, for a mouse and then for touch.
const HELP = {
  select: [
    "Click a section or a seat, or drag a box around seats. Hold Shift to add to your choice. To zoom in on a section, switch to Move.",
    "Tap a section or a seat, or drag a box to add seats. To zoom in on a section, switch to Move.",
  ],
  move: [
    "Drag to move the map, scroll to zoom, and click a section to zoom in. Clicking a seat chooses it.",
    "Drag to move the map, pinch to zoom, and tap a section to zoom in. Tapping a seat chooses it.",
  ],
  officeSelect: [
    "Drag a box around seats to choose several. Click a section to zoom in, then a seat to see who has it.",
    "Drag a box to choose several seats. Tap a section to zoom in, then a seat to see who has it.",
  ],
  officeMove: [
    "Click a section to zoom in, then a seat to see who has it. Shift and click chooses several.",
    "Tap a section to zoom in, then a seat to see who has it.",
  ],
};

function Help({ office, tool, children }) {
  const [mouse, touch] = HELP[office ? { select: "officeSelect", move: "officeMove" }[tool] : tool];
  return (
    <p className="text-xs text-text-tertiary">
      <span className="pointer-coarse:hidden">{mouse}</span>
      <span className="hidden pointer-coarse:inline">{touch}</span>
      {children}
    </p>
  );
}

function Counts({ counts }) {
  const items = [
    [counts.sold, "sold"],
    [counts.given, "given away"],
    [counts.held, "held"],
    [counts.checkout, "in a checkout", true],
    [counts.house, "house seats", true],
    [counts.open, "open"],
    [counts.total, "total"],
  ].filter(([n, , onlySome]) => n || !onlySome);
  return (
    <ul aria-label="Seat counts" className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-text-secondary">
      {items.map(([n, label]) => (
        <li key={label}>
          <span className="font-semibold text-foreground">{n.toLocaleString("en-US")}</span> {label}
        </li>
      ))}
    </ul>
  );
}

// The event's seats on one map, shared by three jobs: painting price levels, holding seats and the box office.
export function SeatsCard({ event, seating, patch, tickets, data }) {
  const { live, assignments, refreshing, failed, reload } = data;
  const mapRef = useRef(null);
  const [mode, setMode] = useState("levels");
  const [tools, setTools] = useState({ levels: "select", holds: "select", office: "move" });
  const [picked, setPicked] = useState(NOBODY);
  const [openId, setOpenId] = useState(null);
  const [moving, setMoving] = useState(null);
  const [editing, setEditing] = useState(null);
  const [giving, setGiving] = useState(null);
  const [order, setOrder] = useState(null);
  const [opening, setOpening] = useState(false);
  const [sending, setSending] = useState(false);

  const index = useMemo(() => buildSeatIndex(live), [live]);
  const facts = useMemo(
    () => seatFacts({ index, assignments, taken: live.taken, paint: live.paint, seating, tickets }),
    [index, assignments, live, seating, tickets],
  );
  const ticketNames = useMemo(() => new Map(tickets.map((t) => [String(t.id), t.name || "Untitled ticket"])), [tickets]);

  // A seat the map no longer has can't stay chosen.
  const chosen = useMemo(() => new Set([...picked].filter((id) => index.seatById.has(id))), [picked, index]);
  const tally = useMemo(() => {
    const seats = [...chosen].map((id) => index.seatById.get(id));
    const free = seats.filter((seat) => isFree(facts.statusOf(seat)));
    return {
      free,
      held: seats.filter((seat) => facts.statusOf(seat) === "held").length,
      inLevel: seats.filter((seat) => facts.levelOf(seat)).length,
      text: describeChoice(index, chosen),
    };
  }, [chosen, index, facts]);

  const office = mode === "office";
  const lit = useMemo(() => {
    if (moving) return new Set([moving.seat.id]);
    return office && openId && !chosen.has(openId) ? new Set([...chosen, openId]) : chosen;
  }, [moving, office, openId, chosen]);
  const look = useMapLook({ mode, index, facts, lit, ticketNames });

  const clearChoice = useCallback(() => setPicked(NOBODY), []);
  const actions = useSeatActions({ event, seating, tickets, patch, live, index, facts, chosen, clearChoice, reload });
  const working = actions.busy || refreshing;
  const tool = moving ? "move" : tools[mode];
  const zoomTo = (seats) => mapRef.current?.zoomTo(seats);

  const choose = (seats, { add = false } = {}) => setPicked(add ? addSeats(chosen, seats) : toggleSeats(chosen, seats));
  const chooseOnly = (seats) => {
    setPicked(addSeats(NOBODY, seats));
    mapRef.current?.show(seats);
  };

  const changeMode = (next) => {
    setMode(next);
    setMoving(null);
  };

  const moveTo = async (seat) => {
    const name = seatName(index, seat);
    if (seat.id === moving.seat.id) {
      toast.info(`${name} is the seat they have now. Pick another.`);
      return;
    }
    const status = facts.statusOf(seat);
    if (!isFree(status)) {
      toast.error(`${name} is ${STATUS_WORDS[status]}. Pick a free or held seat.`);
      return;
    }
    if (await actions.move(moving.assignment, moving.seat, seat)) setMoving(null);
  };

  const onSeat = (seat, { shift }) => {
    if (moving) {
      if (!working) moveTo(seat);
    } else if (office && !shift) setOpenId(seat.id);
    else choose([seat], { add: shift && !office });
  };

  const onSection = (section, { shift }) => {
    if (office || tool !== "select") return false;
    choose(index.seatsBySection.get(section.id) || [], { add: shift });
    return true;
  };

  const onBox = (seats, { add }) => {
    if (seats.length || !add) setPicked(addSeats(add ? chosen : NOBODY, seats));
  };

  const pickResult = (seat) => {
    zoomTo([seat]);
    if (moving) {
      if (!working) moveTo(seat);
    } else setOpenId(seat.id);
  };

  const startGiving = (seats, leftOut = 0) => {
    setOpenId(null);
    setGiving({ seatIds: seats.map((seat) => seat.id), leftOut });
  };

  const showOrder = async (orderId) => {
    setOpening(true);
    const found = await getOrder(orderId);
    setOpening(false);
    if (!found) {
      toast.error("Couldn't open the order. Try again.");
      return;
    }
    setOpenId(null);
    setOrder(found);
  };

  const sendEmail = async (orderId) => {
    setSending(true);
    await emailTickets(orderId);
    setSending(false);
  };

  // A refund or a cancelled order can put its seats back on sale.
  const orderChanged = async (orderId) => {
    reload();
    const fresh = await getOrder(orderId);
    if (fresh) setOrder((current) => (current?.id === orderId ? fresh : current));
  };

  const openSeat = office && openId ? index.seatById.get(openId) || null : null;

  return (
    <SectionCard
      title="Seats"
      description="Set prices seat by seat, hold seats back, and see who has each one."
      action={
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
          onClick={reload}
          disabled={working}
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
        </Button>
      }
    >
      <div className="@container/seats space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs tabs={MODES} value={mode} onChange={changeMode} className="w-full @xl/seats:w-auto" />
          <Counts counts={facts.counts} />
        </div>

        {failed ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            Couldn&apos;t refresh the seats, so what you see may be out of date.
            <Button size="sm" variant="outline" onClick={reload} disabled={working} className="border-border bg-transparent text-foreground">
              Try Again
            </Button>
          </div>
        ) : null}

        <div className="grid gap-5 @3xl/seats:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-3">
            {moving ? (
              <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground">
                <span className="min-w-0">
                  Moving <span className="font-medium">{personOf(moving.assignment)}</span> from {seatName(index, moving.seat)}. Click a free or held seat.
                </span>
                <Button size="sm" variant="outline" onClick={() => setMoving(null)} className="border-border bg-transparent text-foreground hover:bg-surface-active">
                  Cancel Move
                </Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedTabs tabs={TOOLS} value={tool} onChange={(next) => setTools((prev) => ({ ...prev, [mode]: next }))} className="w-auto" />
                  <SectionsMenu index={index} chosen={chosen} onToggle={(seats) => choose(seats)} onZoom={zoomTo} />
                </div>
                <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface-card py-1.5 pl-3 pr-1.5">
                  <p aria-live="polite" className="min-w-0 flex-1 basis-full truncate text-sm text-text-secondary @md/seats:basis-0">
                    {chosen.size ? (
                      <>
                        <span className="font-medium tabular-nums text-foreground">{seatsWord(chosen.size)} chosen</span>
                        <span className="ml-2 text-xs">{tally.text}</span>
                      </>
                    ) : (
                      "No seats chosen"
                    )}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" disabled={!chosen.size} onClick={() => setPicked(wholeRows(index, chosen))} className="text-muted-foreground hover:text-foreground">
                      <Rows3 className="h-4 w-4" /> Whole Rows
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!chosen.size} onClick={clearChoice} className="text-muted-foreground hover:text-foreground">
                      <X className="h-4 w-4" /> Clear
                    </Button>
                  </div>
                </div>
              </>
            )}

            <SeatMap
              ref={mapRef}
              className="h-[24rem] @xl/seats:h-[32rem] @3xl/seats:h-[38rem]"
              live={live}
              index={index}
              tool={tool}
              stateOf={look.stateOf}
              colorOf={look.colorOf}
              labelOf={look.labelOf}
              sectionMeta={look.sectionMeta}
              colorBySectionId={look.colorBySectionId}
              onSeat={onSeat}
              onSection={onSection}
              onBox={onBox}
            />

            <ul aria-label="Colour key" className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-text-secondary">
              {look.legend.map((item) => (
                <li key={item.key || item.label} className="inline-flex items-center gap-1.5">
                  <Swatch color={item.color} className="h-2.5 w-2.5" />
                  {item.label}
                </li>
              ))}
            </ul>
            {moving ? null : (
              <Help office={office} tool={tool}>
                {mode === "levels" ? " Sold seats are paler." : ""}
              </Help>
            )}
          </div>

          <div className={office ? "order-first min-w-0 @3xl/seats:order-none" : "min-w-0"}>
            {mode === "levels" ? (
              <LevelsPanel
                facts={facts}
                ticketNames={ticketNames}
                chosen={chosen}
                chosenInLevel={tally.inLevel}
                working={working}
                onAdd={() => setEditing({ kind: "level", item: { color: nextColor(facts.levels) } })}
                onEdit={(item) => setEditing({ kind: "level", item })}
                onDelete={actions.deleteLevel}
                onPaint={actions.paint}
                onClear={actions.clearLevel}
                onChoose={(level) => chooseOnly([...index.seatById.values()].filter((seat) => facts.levelOf(seat)?.id === level.id))}
              />
            ) : null}
            {mode === "holds" ? (
              <HoldsPanel
                facts={facts}
                plainColor={look.neutral.hold}
                chosenFree={tally.free.length}
                chosenHeld={tally.held}
                working={working}
                onAdd={() => setEditing({ kind: "hold", item: { color: nextColor(facts.holds) } })}
                onEdit={(item) => setEditing({ kind: "hold", item })}
                onDelete={actions.deleteHold}
                onHold={actions.hold}
                onRelease={actions.release}
                onChoose={chooseOnly}
              />
            ) : null}
            {office ? (
              <OfficePanel
                index={index}
                facts={facts}
                assignments={assignments}
                moving={Boolean(moving)}
                chosenFree={tally.free.length}
                working={working}
                onPick={pickResult}
                onGive={() => startGiving(tally.free, chosen.size - tally.free.length)}
              />
            ) : null}
          </div>
        </div>
      </div>

      <SeatSheet
        seat={openSeat}
        index={index}
        facts={facts}
        ticketNames={ticketNames}
        sellsText={look.sellsText}
        chosen={chosen}
        chosenFree={tally.free.length}
        opening={opening}
        sending={sending}
        working={working}
        onClose={() => setOpenId(null)}
        onOpenOrder={showOrder}
        onMove={(seat, assignment) => {
          setOpenId(null);
          setMoving({ seat, assignment });
        }}
        onEmail={sendEmail}
        onGive={(seat) => startGiving([seat])}
        onGiveChosen={(seat) => startGiving(chosen.has(seat.id) ? tally.free : [...tally.free, seat], chosen.size - tally.free.length)}
        onToggle={(seat) => {
          choose([seat]);
          setOpenId(null);
        }}
      />
      {editing ? (
        <KindDialog
          key={`${editing.kind}:${editing.item.id || "new"}`}
          kind={editing.kind}
          item={editing.item}
          tickets={tickets}
          onSave={editing.kind === "level" ? actions.saveLevel : actions.saveHold}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {giving ? (
        <GiveDialog index={index} seatIds={giving.seatIds} leftOut={giving.leftOut} tickets={tickets} busy={actions.busy} onGive={actions.give} onClose={() => setGiving(null)} />
      ) : null}
      <OrderDetailDrawer
        order={order}
        eventName={event.name}
        onOpenChange={(open) => !open && setOrder(null)}
        onRefunded={orderChanged}
        onCancelled={orderChanged}
        onReissued={() => {
          setOrder(null);
          reload();
        }}
      />
      {actions.dialog}
    </SectionCard>
  );
}
