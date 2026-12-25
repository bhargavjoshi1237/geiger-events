"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { Armchair, Download, LayoutGrid, Tags } from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";

import { Button, LogoLoading } from "@geiger/ui";
import { fade, neutralsFor } from "@/components/internal/screens/events/seating/colors";
import { buildSeatIndex } from "@/components/internal/screens/events/seating/selection";
import { useSeatingData } from "@/components/internal/screens/events/seating/use_seating_data";
import { seatKindLabel } from "@/components/internal/screens/venues/seat_map_kinds";
import { downloadText, fileSafe } from "@/components/internal/screens/workspace/object/csv";
import { LoadError, SegmentedTabs } from "@/components/internal/shared/screen_kit";
import { VenueChart } from "@/components/internal/shared/venue_chart";
import { measureSeatPitch, seatOpacity } from "@/lib/seating/viewport";
import { isStanding } from "@/lib/seating/zones";
import { getOrder } from "@/lib/supabase/orders";
import { toCsv } from "@/lib/workspace/records/csv";

import { mainGroup, matchSales, matchText, mix, moneyTexts, seatList, seatSales, seatText, sectionListing, sectionText, soldOf, soldShare } from "./seat_sales";
import { PriceKey, SectionKey, StatusKey } from "./seat_sales_key";

// The box office's own colours for these.
const STATUS_COLOR = { sold: "#30a890", given: "#8546e8", checkout: "#d48140" };

const HELP = {
  price: "Solid seats are sold, pale ones are open, and grey ones are given away, held or not on sale.",
  section: "The more of a section has sold, the stronger its colour.",
  status: "The more of a section has sold, the stronger its colour.",
};

const everySeat = () => true;

// What has sold on an event's seat map. `matching` is the orders a search left in, or null; `onOpen` can get an order newer than `orders`.
export function SeatSalesMap({ event, orders, matching = null, orderRef, onOpen }) {
  const { live, assignments, loading, refreshing, failed, reload } = useSeatingData(event.id, event.seating?.seatMapId);

  // A refund or a cancelled order puts its seats back on sale, so they are read again.
  const closed = useMemo(() => orders.filter((o) => o.eventId === event.id && (o.cancelledAt || o.displayStatus === "Refunded")).length, [orders, event.id]);
  const [seenClosed, setSeenClosed] = useState(closed);
  if (closed !== seenClosed) {
    setSeenClosed(closed);
    reload();
  }

  if (!live || !assignments) {
    if (!loading && !refreshing) return <LoadError what="the seat map" onRetry={reload} />;
    return (
      <div role="status" aria-label="Loading the seat map" className="flex h-80 items-center justify-center rounded-xl border border-border bg-surface-subtle text-text-secondary">
        <LogoLoading size={48} />
      </div>
    );
  }

  return (
    <div className="@container/sales space-y-4">
      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
          Couldn&apos;t refresh the seats, so what you see may be out of date.
          <Button size="sm" variant="outline" onClick={reload} disabled={refreshing} className="border-border bg-transparent text-foreground">
            Try Again
          </Button>
        </div>
      ) : null}
      <SalesMap event={event} live={live} assignments={assignments} orders={orders} matching={matching} orderRef={orderRef} onOpen={onOpen} />
    </div>
  );
}

function SalesMap({ event, live, assignments, orders, matching, orderRef, onOpen }) {
  const chartRef = useRef(null);
  const chairsShown = useRef(false);
  const [view, setView] = useState("price");
  const [tapped, setTapped] = useState(null);
  const { resolvedTheme } = useTheme();
  const neutral = useMemo(() => neutralsFor(resolvedTheme === "light"), [resolvedTheme]);

  const index = useMemo(() => buildSeatIndex(live), [live]);
  const pitch = useMemo(() => measureSeatPitch(live.seats, live.aspect), [live]);
  const sales = useMemo(() => seatSales({ event, index, live, assignments, orders }), [event, index, live, assignments, orders]);
  const found = useMemo(() => (matching ? matchSales(sales, matching) : null), [sales, matching]);

  const statusColors = useMemo(() => ({ ...STATUS_COLOR, held: neutral.hold, open: neutral.open, off: neutral.faint }), [neutral]);
  const pale = useMemo(() => new Map(sales.groups.map((group) => [group.key, group.color ? fade(group.color) : neutral.faint])), [sales, neutral]);

  const stateOf = useCallback((seat) => (found && !found.seats.has(seat.id) ? "dim" : sales.statusOf(seat)), [found, sales]);
  const colorOf = useCallback(
    (seat, state) => {
      if (state === "dim") return neutral.faint;
      if (view !== "price") return statusColors[state];
      const group = sales.groupOf(seat);
      if (found || state === "sold") return group?.color || neutral.hold;
      if (state === "open") return pale.get(group?.key);
      return state === "off" ? neutral.faint : neutral.open;
    },
    [view, found, sales, statusColors, pale, neutral],
  );
  const labelOf = useCallback((seat) => seatText({ sales, index, event }, seat), [sales, index, event]);
  const sectionLabel = useCallback((section) => sectionText({ sales, event, found }, section), [sales, event, found]);

  // Worked out once per section, because the chart asks again on every frame.
  const listings = useMemo(() => new Map(live.sections.map((s) => [s.id, sectionListing({ sales, event, found }, s)])), [live, sales, event, found]);
  const sectionMeta = useCallback((section) => listings.get(section.id) || {}, [listings]);

  const colorBySectionId = useMemo(() => {
    const colors = {};
    for (const section of live.sections) {
      const own = isStanding(section) ? sales.poolOf(section) : mainGroup(sales, section.id);
      if (found && !found.inSection(section)) colors[section.id] = { hex: neutral.faint };
      else if (view !== "price") colors[section.id] = { hex: mix(neutral.open, STATUS_COLOR.sold, soldShare(sales, section)) };
      else colors[section.id] = { hex: own?.color || neutral.faint };
    }
    return colors;
  }, [live, sales, found, view, neutral]);

  // A zone has no chairs to colour, so its total is written on it, unless other zones share that total.
  const sections = useMemo(
    () =>
      live.sections.map((section) => {
        const pool = isStanding(section) ? sales.poolOf(section) : null;
        return pool?.zones.length === 1 ? { ...section, label: section.name, name: `${section.name}\n${soldOf(pool.sold, pool.capacity)} sold` } : section;
      }),
    [live, sales],
  );

  const onSeatClick = useCallback(
    async (seat) => {
      const orderId = sales.assignmentOf(seat)?.orderId;
      setTapped(orderId ? null : seat);
      if (!orderId) return;
      const order = sales.orderById.get(orderId) || (await getOrder(orderId));
      if (order) onOpen(order);
      else toast.error("Couldn't open the order. Try again.");
    },
    [sales, onOpen],
  );

  const onViewChange = useCallback((area) => {
    chairsShown.current = seatOpacity(area.spanY) > 0.4;
  }, []);
  // Up close, a click between two chairs is a near miss, so the map stays where it is.
  const onSectionClick = useCallback((section) => chairsShown.current && !isStanding(section), []);

  // One section is zoomed to; several are shown as a whole, where the ones with a match keep their colour.
  const showFound = () => {
    const seats = [...found.seats].map((id) => index.seatById.get(id));
    if (new Set(seats.map((seat) => seat.sectionId)).size > 1) chartRef.current?.fit();
    else chartRef.current?.focusSeats(seats);
  };

  // Every seat, or only the ones a search left in.
  const exportSeats = () => {
    const day = new Date().toISOString().slice(0, 10);
    downloadText(`${fileSafe(event.name || "event")}-seats-${day}.csv`, toCsv(seatList({ sales, index, event }, { found, refOf: (order) => orderRef(order.id), kindOf: seatKindLabel })));
  };

  const { elsewhere } = sales;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { value: "price", label: sales.levels.length ? "Price levels" : "Tickets", icon: Tags },
            { value: "section", label: "Sections", icon: LayoutGrid },
            { value: "status", label: "Status", icon: Armchair },
          ]}
          value={view}
          onChange={setView}
          className="w-auto"
        />
        <div className="flex min-h-8 items-center gap-2">
          <p aria-live="polite" className="text-sm text-text-secondary">
            {found ? matchText(found) : ""}
          </p>
          {found?.seats.size ? (
            <Button size="sm" variant="outline" onClick={showFound} className="border-border bg-transparent text-foreground hover:bg-surface-active">
              Show on Map
            </Button>
          ) : null}
          {!found || found.seats.size ? (
            <Button size="sm" variant="ghost" onClick={exportSeats} className="text-muted-foreground hover:bg-surface-active hover:text-foreground">
              <Download className="h-4 w-4" /> {found ? "Export These Seats" : "Export Seats"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-5 @3xl/sales:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-3">
          <div role="group" aria-label={`Seat sales for ${event.name || "this event"}`} className="overflow-hidden rounded-xl border border-border bg-surface-card">
            <VenueChart
              ref={chartRef}
              className="h-[24rem] @xl/sales:h-[32rem] @3xl/sales:h-[38rem]"
              sections={sections}
              seats={live.seats}
              field={live.field}
              aspect={live.aspect}
              seatPitch={pitch}
              seatState={stateOf}
              seatColorOf={colorOf}
              seatLabel={labelOf}
              seatInteractive={everySeat}
              sectionLabel={sectionLabel}
              sectionMeta={sectionMeta}
              colorBySectionId={colorBySectionId}
              onSeatClick={onSeatClick}
              onSectionClick={onSectionClick}
              onViewChange={onViewChange}
            />
          </div>
          <p role="status" className={tapped ? "text-sm text-foreground" : "sr-only"}>
            {tapped ? labelOf(tapped) : ""}
          </p>
          <p className="text-xs text-text-tertiary">
            {found ? "Only the seats that match are in colour." : HELP[view]} Choose a section to zoom in, then a sold seat to open its order.
          </p>
        </div>

        <div className="min-w-0 space-y-3">
          {view === "status" ? (
            <StatusKey sales={sales} colors={statusColors} />
          ) : view === "section" ? (
            <SectionKey sales={sales} event={event} sections={live.sections} />
          ) : (
            <PriceKey sales={sales} event={event} noTicketColor={neutral.hold} />
          )}
          {view !== "status" ? (
            <p className="text-xs text-text-tertiary">Ticket prices as sold, before early-bird and other discounts, add-ons, fees and part refunds. Cancelled and fully refunded orders are left out.</p>
          ) : null}
          {elsewhere.sold || elsewhere.given ? (
            <p className="text-xs text-text-secondary">
              {`Not counted here: ${elsewhere.sold.toLocaleString("en-US")} sold (${moneyTexts(elsewhere.money, event).join(" and ")}) and ${elsewhere.given.toLocaleString("en-US")} given away in seats that are no longer on this map.`}
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}
