"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArmchairIcon } from "lucide-react";
import { toast } from "sonner";

import { Button, LogoLoading } from "@geiger/ui";
import { EmptyState, StatsBar } from "@/components/internal/shared/screen_kit";
import { MapFloorPanel } from "@/components/internal/shared/map_floor_panel";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { VenueChart } from "@/components/internal/shared/venue_chart";
import { nextSectionName } from "@/lib/seating/duplicate";
import { aspectRatio } from "@/lib/seating/geometry";
import { normalizePlace, normalizePlaces, placeName } from "@/lib/seating/places";
import { hasCustomLabels } from "@/lib/seating/reconcile";
import { chairNote, isRestricted } from "@/lib/seating/seat_rules";
import { isTraced } from "@/lib/seating/traced";
import { measureSeatPitch, seatOpacity } from "@/lib/seating/viewport";
import { createBowl, importManifest, rebuildMapSeats, updateSeatMap } from "@/lib/supabase/seat_maps";
import { uploadVenueImage } from "@/lib/supabase/storage";
import { cn } from "@/lib/utils";

import { GroupPanel, SeatLegend, SeatsCard } from "./seat_map_choice_cards";
import { BowlDialog, ImportDialog } from "./seat_map_dialogs";
import { useFloorGestures, useMapShortcuts } from "./seat_map_gestures";
import { FREE_SEATS, useSeatMapEdits } from "./seat_map_hook";
import { REMOVED, SEAT_KIND_HEX, seatKindLabel } from "./seat_map_kinds";
import { boxInWindow, toggle } from "./seat_map_picks";
import { EditablePlaces, PlacePanel, PlacesCard } from "./seat_map_places";
import { sectionRows } from "./seat_map_rows";
import { SectionPanel } from "./seat_map_section_panel";
import { SeatMapToolbar } from "./seat_map_toolbar";
import { deleteSectionsText, nameSections, seatsWord, sectionsWord } from "./seat_map_words";

// The editor for one seat map: sections are boxes dragged around the floor, and choosing one shows its chairs.

const NONE = [];

const NEW_LAYOUT = {
  rows: 8,
  seatsPerRow: 12,
  rowLabels: "alpha",
  rowLabelStart: "A",
  numbering: "continental",
  curve: 0,
  rake: 0,
  aisleAfter: [],
};

function newSection(mapId, sections) {
  const names = sections.map((s) => s.name);
  const name = `Section ${sections.length + 1}`;
  return {
    id: crypto.randomUUID(),
    seatMapId: mapId,
    name: names.includes(name) ? nextSectionName(name, names) : name,
    kind: "seated",
    x: 10,
    y: 10,
    width: 40,
    height: 25,
    rotation: 0,
    layout: NEW_LAYOUT,
    capacity: 0,
    sortOrder: Math.max(-1, ...sections.map((s) => s.sortOrder)) + 1,
    viewUrl: "",
    viewPath: "",
  };
}

// "Row C seat 4 · Wheelchair · Ramp at the end"
const seatLabel = (seat) =>
  [`Row ${seat.rowLabel} seat ${seat.seatLabel}`, ...(seat.active ? [isRestricted(seat) ? "" : seatKindLabel(seat.kind), chairNote(seat)] : [REMOVED.label])]
    .filter(Boolean)
    .join(" · ");

// The part of a traced section's box that is the section, so the corners outside its shape press what is behind them.
const tracedClip = (section) => `polygon(${section.layout.plan.shape.map((point) => point.map((n) => `${(n * 100).toFixed(2)}%`).join(" ")).join(",")})`;

const DRAGGED = { move: "Move", resize: "Resize" };

export function SeatMapEditor({ mapId, onBack }) {
  const [{ loaded, saved, view, shown, steps }, edits] = useSeatMapEdits(mapId);
  const [pickedIds, setPickedIds] = useState(NONE);
  const [chairIds, setChairIds] = useState(NONE);
  const [placeId, setPlaceId] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [bowlOpen, setBowlOpen] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  // The part of the floor the canvas is drawing; the section boxes are placed against it, so the two can't drift apart.
  const [chartWindow, setChartWindow] = useState(null);
  const [hovered, setHovered] = useState(null);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const canvasRef = useRef(null);
  const floorRef = useRef(null);
  const panelRef = useRef(null);

  const sections = shown?.sections ?? NONE;
  const seats = shown?.seats ?? NONE;
  const ar = useMemo(() => aspectRatio(shown?.aspect), [shown?.aspect]);

  // Read from what's on the map now, so a section or chair that is gone can't stay chosen.
  const picked = useMemo(() => sections.filter((s) => pickedIds.includes(s.id)), [sections, pickedIds]);
  const one = picked.length === 1 ? picked[0] : null;
  const oneId = one?.id ?? null;
  const seated = Boolean(one) && one.kind !== "ga";
  const chairs = useMemo(() => (oneId ? seats.filter((s) => s.sectionId === oneId) : NONE), [seats, oneId]);
  const chosen = useMemo(() => {
    const ids = new Set(chairIds);
    return ids.size && seated ? chairs.filter((s) => ids.has(s.id)) : NONE;
  }, [chairs, chairIds, seated]);

  // The options for chosen chairs open at the top of the panel, which may be scrolled away; beside the map there is room to bring them back.
  const hasChosen = chosen.length > 0;
  useEffect(() => {
    if (hasChosen && window.matchMedia("(min-width: 80rem)").matches) panelRef.current?.scrollIntoView({ block: "nearest" });
  }, [hasChosen]);
  const chosenIds = useMemo(() => new Set(chosen.map((s) => s.id)), [chosen]);
  const seatState = useCallback((seat) => (chosenIds.has(seat.id) ? "selected" : seat.active ? seat.kind || "standard" : REMOVED.value), [chosenIds]);
  const chairsShown = seated && chairs.length > 0 && Boolean(chartWindow) && seatOpacity(chartWindow.spanY) > 0.4;

  // The panel reads the section without the typing or dragging going on, and its rows from the last save, where chairs and layout agree.
  const panelSection = useMemo(() => view?.sections.find((s) => s.id === oneId) ?? null, [view?.sections, oneId]);
  const { rows, customLabels } = useMemo(() => {
    if (!panelSection || panelSection.kind === "ga" || isTraced(panelSection)) return { rows: NONE, customLabels: false };
    const last = saved.sections.find((s) => s.id === panelSection.id);
    const from = last ? saved : view;
    const base = last ?? panelSection;
    const own = from.seats.filter((s) => s.sectionId === base.id);
    return { rows: sectionRows(panelSection, base, own, from.aspect), customLabels: hasCustomLabels(own, base, from.aspect) };
  }, [panelSection, saved, view]);

  const places = useMemo(() => normalizePlaces(shown?.config?.places), [shown?.config?.places]);
  const place = places.find((item) => item.id === placeId) ?? null;

  const seatCounts = useMemo(() => {
    const counts = new Map();
    for (const seat of seats) if (seat.active) counts.set(seat.sectionId, (counts.get(seat.sectionId) || 0) + 1);
    return counts;
  }, [seats]);
  const placesIn = (section) => (section.kind === "ga" ? section.capacity : seatCounts.get(section.id) || 0);
  const sectionMeta = useMemo(
    () => (section) => ({ available: section.kind === "ga" ? section.capacity : seatCounts.get(section.id) || 0, price: null }),
    [seatCounts],
  );
  const seatPitch = useMemo(() => measureSeatPitch(chairs, shown?.aspect), [chairs, shown?.aspect]);

  const stats = useMemo(() => {
    const zones = sections.filter((s) => s.kind === "ga");
    const standing = zones.reduce((sum, s) => sum + (Number(s.capacity) || 0), 0);
    // A zone that used to be seated still has its chairs, but sells by capacity.
    const zoneIds = new Set(zones.map((s) => s.id));
    const inUse = seats.filter((s) => s.active && !zoneIds.has(s.sectionId));
    const accessible = inUse.filter((s) => s.kind === "wheelchair" || s.kind === "companion").length;
    return [
      { label: "Seats", value: String(inUse.length), footer: `${sections.length - zones.length} sections` },
      { label: "GA capacity", value: String(standing), footer: `${zones.length} zones` },
      { label: "Accessible", value: String(accessible), footer: "Wheelchair + companion" },
      { label: "Total capacity", value: String(inUse.length + standing), footer: "Seated + standing" },
    ];
  }, [sections, seats]);

  // --- choosing ------------------------------------------------------------

  const pickSections = (ids) => {
    setPickedIds(ids);
    setChairIds(NONE);
    setPlaceId(null);
    setHovered(null);
  };

  const pickPlace = (id) => {
    // Fields save when they're left, so leave the open one before the panel changes. A place keeps the focus, for the arrow keys.
    if (!document.activeElement?.closest?.("[data-place]")) document.activeElement?.blur?.();
    pickSections(NONE);
    setPlaceId(id);
  };

  const gestures = useFloorGestures({
    canvasRef,
    floorRef,
    edits,
    sections,
    picked,
    one,
    chosen,
    chairsShown,
    selecting,
    ar,
    pickSections,
    pickChairs: setChairIds,
    onDragged: (type, patches) => {
      const ids = patches.map((p) => p.id);
      edits.editSections(`${DRAGGED[type]} ${nameSections(sections.filter((s) => ids.includes(s.id)))}`, patches);
    },
  });

  // The section's box lies over its chairs, so the canvas never sees the mouse there.
  const busyHand = gestures.dragging || Boolean(gestures.box);
  const onHover = (event) => {
    const over = event.pointerType === "mouse" && !busyHand && chairsShown && event.target.closest("[data-section]")?.dataset.section === oneId;
    const seat = over ? canvasRef.current?.seatAt(event.clientX, event.clientY) : null;
    if (seat?.id === hovered?.id) return;
    const edge = floorRef.current.getBoundingClientRect();
    setHovered(seat ? { id: seat.id, left: event.clientX - edge.left, top: event.clientY - edge.top } : null);
  };
  const hoveredSeat = hovered && !busyHand ? chairs.find((s) => s.id === hovered.id) : null;

  // --- changing ------------------------------------------------------------

  const addSection = () => {
    const section = newSection(mapId, sections);
    edits.add(section);
    pickSections([section.id]);
  };

  const savePlaces = (word, item, next) => edits.editFloor({ places: normalizePlaces(next) }, `${word} ${placeName(item)}`);
  const addPlace = (kind) => {
    // It lands in the middle of what's on screen, a little along from one that's already there.
    let [x, y] = chartWindow ? [(chartWindow.xMin + chartWindow.xMax) / 2 / ar, (chartWindow.yMin + chartWindow.yMax) / 2] : [50, 50];
    while (places.some((item) => Math.hypot(item.x - x, item.y - y) < 2) && x < 96 && y < 96) [x, y] = [x + 2.5, y + 2.5];
    const added = normalizePlace({ id: crypto.randomUUID(), kind, x, y });
    savePlaces("Add", added, [...places, added]);
    pickPlace(added.id);
  };
  const editPlace = (id, patch) => {
    const item = places.find((p) => p.id === id);
    if (item) savePlaces("Change", item, places.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };
  const deletePlace = (id) => {
    const item = places.find((p) => p.id === id);
    if (item) savePlaces("Delete", item, places.filter((p) => p.id !== id));
    setPlaceId(null);
  };

  const duplicate = () => {
    const ids = picked.map((s) => s.id);
    // The copies become the choice, unless something else was chosen while they were made.
    edits.duplicate(`Duplicate ${nameSections(picked)}`, ids, (copies) => setPickedIds((current) => (current === pickedIds ? copies : current)));
  };

  const removePicked = async () => {
    const name = nameSections(picked);
    const ids = picked.map((s) => s.id);
    const count = picked.reduce((sum, s) => sum + (seatCounts.get(s.id) || 0), 0);
    const sure = await confirm({
      title: `Delete ${ids.length === 1 ? picked[0].name || "this section" : name}?`,
      description: deleteSectionsText(ids.length, count),
      action: ids.length === 1 ? "Delete Section" : `Delete ${sectionsWord(ids.length, "Section")}`,
      destructive: true,
    });
    if (sure && (await edits.remove(`Delete ${name}`, ids))) {
      toast.success(ids.length === 1 ? "Section deleted." : `${sectionsWord(ids.length)} deleted.`);
    }
  };

  const removeSeats = () => {
    const ids = chosen.filter((s) => s.active).map((s) => s.id);
    if (ids.length) edits.showSeats(`Remove ${seatsWord(ids.length)}`, ids, false);
  };

  useMapShortcuts({
    gestures,
    undo: edits.undo,
    redo: edits.redo,
    duplicate: picked.length ? duplicate : null,
    remove: place ? () => deletePlace(place.id) : !picked.length ? null : chosen.length ? removeSeats : removePicked,
    clear: () => (chosen.length ? setChairIds(NONE) : pickSections(NONE)),
  });

  // On a small screen the map sits above the panel, so it is brought back into view first.
  const zoomToSeats = () => {
    floorRef.current?.scrollIntoView({ block: "nearest" });
    canvasRef.current?.focusSeats(chosen.length ? chosen : chairs);
  };

  // Puts chairs that drifted from their blocks back where the layout says.
  const runRebuild = async () => {
    setRebuilding(true);
    const result = await edits.remake((map) => rebuildMapSeats(mapId, map.aspect));
    setRebuilding(false);
    if (!result) toast.error("Couldn't rebuild the seats.");
    else if (result.partial) toast.error(`Only ${result.sections} sections were rebuilt. Rebuild again to finish the rest.`);
    else toast.success(`Rebuilt ${result.seats.toLocaleString("en-US")} seats across ${result.sections} sections.`);
  };

  // `nextField` is set when the dialog moved the centre feature to suit the shape; it's saved with the ring that goes around it.
  const runBowl = async (drafts, nextField) => {
    const result = await edits.remake(async (map) => {
      const made = await createBowl(mapId, drafts, { replace: map.sections.length > 0, aspect: map.aspect });
      if (made && made !== "locked" && nextField && !(await updateSeatMap(mapId, { config: { ...map.config, field: nextField } }))) {
        toast.error("Couldn't save the floor.");
      }
      return made;
    });
    if (result === "locked") {
      toast.error(`A new bowl replaces every seat on this map, and some are sold or held. ${FREE_SEATS}`);
      return false;
    }
    if (!result) {
      toast.error("Couldn't generate the bowl.");
      return false;
    }
    pickSections(NONE);
    if (result.partial) toast.error(`Generated ${result.sections} sections, but only ${result.seats} seats landed.`);
    else toast.success(`Generated ${result.sections} sections and ${result.seats.toLocaleString("en-US")} seats.`);
    return true;
  };

  const runImport = async (parsed) => {
    const result = await edits.remake((map) => importManifest(mapId, parsed, map.aspect));
    if (!result) {
      toast.error("Couldn't import the manifest.");
      return false;
    }
    toast.success(`Imported ${result.seats} seats across ${result.sections} sections.`);
    return true;
  };

  if (!loaded) {
    return (
      <div className="flex h-64 items-center justify-center text-text-secondary">
        <LogoLoading size={40} />
      </div>
    );
  }

  if (!shown) {
    return (
      <EmptyState
        icon={ArmchairIcon}
        title="Couldn't open this configuration"
        description="It may have been deleted, or the connection dropped."
        action={
          <Button variant="ghost" onClick={onBack}>
            Back To Configurations
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <SeatMapToolbar
        steps={steps}
        edits={edits}
        selecting={selecting}
        onSelecting={setSelecting}
        hasSections={sections.length > 0}
        placeCount={places.length}
        rebuilding={rebuilding}
        onBack={onBack}
        onBowl={() => setBowlOpen(true)}
        onImport={() => setImportOpen(true)}
        onRebuild={runRebuild}
        onAddPlace={addPlace}
        onAdd={addSection}
      />

      <StatsBar stats={stats} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* The canvas draws the venue; the section boxes over it are real elements, so they can be focused and dragged. */}
        <div
          ref={floorRef}
          className={cn(
            "relative overflow-hidden rounded-xl border border-border bg-surface-subtle xl:sticky xl:top-0 xl:self-start",
            selecting && "[&_[role=presentation][aria-hidden]]:cursor-crosshair!",
          )}
          style={{ aspectRatio: shown.aspect }}
          onPointerDownCapture={gestures.onPointerDown}
          onPointerMove={onHover}
          onPointerLeave={() => setHovered(null)}
        >
          <VenueChart
            ref={canvasRef}
            className="absolute inset-0"
            aspect={shown.aspect}
            sections={sections}
            seats={chairs}
            field={shown.field}
            seatPitch={seatPitch}
            panDisabled={selecting || gestures.dragging}
            onViewChange={setChartWindow}
            seatState={seatState}
            seatColors={SEAT_KIND_HEX}
            // Clicks are read from the pointer in seat_map_gestures.js, so the canvas shouldn't zoom on one.
            onSectionClick={() => true}
            seatLabel={seatLabel}
            sectionMeta={sectionMeta}
            // The boxes over the map carry the names, except a traced section's, which goes where its shape has room.
            showNames={isTraced}
          />

          {sections.length === 0 ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="text-sm text-text-secondary">Generate a bowl, add a section, or import a CSV manifest.</p>
            </div>
          ) : null}

          <div className="pointer-events-none absolute inset-0">
            {sections.map((section) => {
              const box = boxInWindow(section, chartWindow, ar);
              if (!box) return null;
              const isPicked = pickedIds.includes(section.id);
              const traced = isTraced(section);
              return (
                <div
                  key={section.id}
                  role="button"
                  tabIndex={0}
                  data-section={section.id}
                  aria-pressed={isPicked}
                  title={section.name}
                  aria-label={`${section.name}, ${placesIn(section)} seats`}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    pickSections(e.shiftKey ? toggle(picked.map((s) => s.id), section.id) : [section.id]);
                  }}
                  className={cn(
                    "@container pointer-events-auto absolute touch-none select-none rounded-lg border transition-colors",
                    selecting ? "cursor-crosshair" : "cursor-move",
                    traced ? "border-transparent" : section.kind === "ga" ? "border-amber-400/30 bg-amber-400/10" : "border-sky-400/30 bg-sky-400/10",
                    isPicked && "ring-2 ring-primary",
                  )}
                  style={{
                    left: `${box.left}%`,
                    top: `${box.top}%`,
                    width: `${box.width}%`,
                    height: `${box.height}%`,
                    transform: section.rotation ? `rotate(${section.rotation}deg)` : undefined,
                    clipPath: traced && !isPicked ? tracedClip(section) : undefined,
                  }}
                >
                  {traced ? null : (
                    <>
                      <span className="pointer-events-none absolute inset-x-1.5 top-1.5 truncate text-[11px] @[5rem]:left-2 @[5rem]:right-9 font-medium uppercase tracking-wide text-foreground">
                        {section.name}
                      </span>
                      <span className="pointer-events-none absolute right-2 top-1.5 hidden text-[11px] tabular-nums @[5rem]:block text-text-secondary">{placesIn(section)}</span>
                    </>
                  )}
                  {section.id === oneId ? (
                    <span
                      role="presentation"
                      data-resize
                      className="absolute -bottom-1 -right-1 h-3 w-3 cursor-se-resize rounded-sm border border-primary bg-background"
                    />
                  ) : null}
                </div>
              );
            })}
            {chartWindow ? (
              <EditablePlaces
                places={places}
                view={chartWindow}
                ar={ar}
                selectedId={placeId}
                onSelect={pickPlace}
                onChange={editPlace}
                onDelete={deletePlace}
                toDelta={(dx, dy) => canvasRef.current.toPercentDelta(dx, dy)}
              />
            ) : null}
          </div>

          {gestures.box ? (
            <span aria-hidden="true" className="pointer-events-none absolute z-20 rounded-sm border border-primary bg-primary/10" style={gestures.box} />
          ) : null}
          {hoveredSeat ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute z-20 w-max max-w-[15rem] -translate-x-1/2 -translate-y-[calc(100%+0.7rem)] rounded-lg border border-white/10 bg-black/85 px-2.5 py-1.5 text-xs font-medium text-white shadow-xl shadow-black/50"
              style={{ left: hovered.left, top: hovered.top }}
            >
              {seatLabel(hoveredSeat)}
            </span>
          ) : null}
        </div>

        <div className="space-y-4">
          {hasChosen ? (
            <div ref={panelRef}>
              <SeatsCard seats={chosen} edits={edits} onRemove={removeSeats} onClear={() => setChairIds(NONE)} />
            </div>
          ) : null}
          {picked.length > 1 ? (
            <GroupPanel
              sections={picked}
              seatCount={picked.reduce((sum, s) => sum + (s.kind === "ga" ? 0 : seatCounts.get(s.id) || 0), 0)}
              ar={ar}
              edits={edits}
              onDuplicate={duplicate}
              onDelete={removePicked}
            />
          ) : null}
          {panelSection ? (
            <SectionPanel
              key={panelSection.id}
              section={panelSection}
              rows={rows}
              seatCount={seatCounts.get(panelSection.id) || 0}
              customLabels={customLabels}
              venueId={shown.venueId}
              edits={edits}
              onDuplicate={duplicate}
              onDelete={removePicked}
            />
          ) : null}
          {seated ? <SeatLegend onZoom={zoomToSeats} /> : null}
          {place ? (
            <PlacePanel key={place.id} place={place} onChange={(patch) => editPlace(place.id, patch)} onDelete={() => deletePlace(place.id)} />
          ) : picked.length === 0 ? (
            <>
              <MapFloorPanel
                config={shown.config}
                field={shown.field}
                background={shown.background}
                onChange={(partial) => edits.editFloor(partial)}
                onUpload={(file) => uploadVenueImage(shown.venueId, file)}
                description="Pick a section on the floor to edit its rows and seats, or set the room up here."
              />
              <PlacesCard places={places} onSelect={pickPlace} />
            </>
          ) : null}
        </div>
      </div>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onImport={runImport} />
      <BowlDialog
        open={bowlOpen}
        onOpenChange={setBowlOpen}
        field={shown.field}
        aspect={shown.aspect}
        hasSections={sections.length > 0}
        onGenerate={runBowl}
      />
      {confirmDialog}
    </div>
  );
}

export default SeatMapEditor;
