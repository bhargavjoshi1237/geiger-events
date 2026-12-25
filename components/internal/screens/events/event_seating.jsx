"use client";

import React, { useEffect, useState } from "react";
import { Armchair } from "lucide-react";

import {
  EditorSectionHeader,
  EmptyState,
  Field,
  LoadError,
  SectionCard,
  SettingRow,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import {
  Input,
  LogoLoading,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui";
import { useEventConfig } from "@/lib/events/use-event-config";
import { focusChoices } from "@/lib/seating/seat_view";
import { listSeatMaps, listSections } from "@/lib/supabase/seat_maps";

import { SeatsCard } from "./seating/seats_card";
import { SectionTicketsCard } from "./seating/section_tickets_card";
import { useSeatingData } from "./seating/use_seating_data";

const DEFAULT_SEATING = {
  seatMapId: "",
  mode: "map-first",
  sectionTiers: {},
  holdMinutes: 10,
};

const NONE = "__none__";
const NO_TICKETS = [];
const NO_PLAN = { mapId: "", sections: null };

export function EventSeatingSection({ event, headerItem }) {
  const [seating, setSeating, saveSeating] = useEventConfig(
    event,
    "seating",
    DEFAULT_SEATING,
  );

  const [maps, setMaps] = useState([]);
  const [loadingMaps, setLoadingMaps] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoadingMaps);

  const tickets = Array.isArray(event?.tickets) ? event.tickets : NO_TICKETS;

  // The seats come from the server, so a newly picked map is read once it's saved.
  const savedMapId = event?.seating?.seatMapId || "";
  const mapSaved = savedMapId === (seating.seatMapId || "");
  const seatData = useSeatingData(event?.id, mapSaved ? savedMapId : "");
  const { live, assignments, loading, refreshing, reload } = seatData;

  useEffect(() => {
    if (!event?.venueId) return undefined;
    let alive = true;
    listSeatMaps(event.venueId).then((rows) => {
      if (!alive) return;
      setMaps(rows ?? []);
      setLoadFailed(!rows);
      setLoadingMaps(false);
    });
    return () => {
      alive = false;
    };
  }, [event?.venueId, attempt, setLoadFailed]);

  // The sections alone load at once; the seats of an arena take a while and mustn't hold them up.
  const mapId = seating.seatMapId || "";
  const [plan, setPlan] = useState(NO_PLAN);
  useEffect(() => {
    if (!mapId) return undefined;
    let alive = true;
    listSections(mapId).then((rows) => {
      if (alive) setPlan({ mapId, sections: rows });
    });
    return () => {
      alive = false;
    };
  }, [mapId]);

  const patch = async (partial) => {
    const next = { ...seating, ...partial };
    setSeating(next);
    const ok = await saveSeating(next);
    // What didn't save can't stay on screen: seats would be painted with a level nobody else can see.
    if (!ok) setSeating(seating);
    return ok;
  };

  if (!event?.venueId) {
    return (
      <>
        {headerItem ? (
          <EditorSectionHeader title={headerItem.label} description={headerItem.desc} />
        ) : null}
        <EmptyState
          icon={Armchair}
          title="Pick a venue first"
          description="Seat maps belong to a venue. Set this event's venue on the Location tab, then build or choose a configuration here."
        />
      </>
    );
  }

  if (loadingMaps) {
    return (
      <div className="flex h-40 items-center justify-center text-text-secondary">
        <LogoLoading size={40} />
      </div>
    );
  }

  if (loadFailed) {
    return (
      <>
        {headerItem ? (
          <EditorSectionHeader title={headerItem.label} description={headerItem.desc} />
        ) : null}
        <LoadError what="the seat maps" onRetry={retryLoad} />
      </>
    );
  }

  if (maps.length === 0) {
    return (
      <>
        {headerItem ? (
          <EditorSectionHeader title={headerItem.label} description={headerItem.desc} />
        ) : null}
        <EmptyState
          icon={Armchair}
          title="This venue has no seat maps"
          description="Open the venue and build a seat map configuration — sections, rows and seats — then come back to attach it to this event."
        />
      </>
    );
  }

  const sections = live?.sections ?? (plan.mapId === mapId ? plan.sections : null) ?? [];
  const seatedSections = sections.filter((s) => s.kind !== "ga");
  const view = seating.seatView ?? {};
  const facing = live ? focusChoices(live) : [];
  const setView = (partial) => patch({ seatView: { ...view, ...partial } });

  return (
    <div className="space-y-6">
      {headerItem ? (
        <EditorSectionHeader title={headerItem.label} description={headerItem.desc} />
      ) : null}

      <SectionCard
        title="Configuration"
        description="Which layout this event sells, and how buyers choose their seats."
      >
        <div className="grid gap-4">
          <Field label="Seat map" hint="Built on the venue, reusable across events.">
            <Select
              value={seating.seatMapId || NONE}
              onValueChange={(v) => patch({ seatMapId: v === NONE ? "" : v })}
            >
              <SelectTrigger>
                <SelectValue placeholder="No seating — sell general admission" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No seating (general admission)</SelectItem>
                {maps.map((map) => (
                  <SelectItem key={map.id} value={map.id}>
                    {map.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {seating.seatMapId ? (
            <>
              <Field
                label="How buyers choose"
                hint="Map-first prices by section. Ticket-first asks for a ticket, then opens the map; a seat in another section changes their ticket."
              >
                <Select value={seating.mode} onValueChange={(v) => patch({ mode: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="map-first">
                      Map first — the section sets the price
                    </SelectItem>
                    <SelectItem value="type-first">
                      Ticket and quantity first, then pick seats
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Hold seats for" hint="Minutes a seat stays reserved while a buyer pays.">
                <Input
                  type="number"
                  min={1}
                  max={60}
                  inputMode="numeric"
                  value={seating.holdMinutes ?? 10}
                  onChange={(e) => setSeating({ ...seating, holdMinutes: Number(e.target.value) || 10 })}
                  onBlur={() => saveSeating(seating)}
                  className="tabular-nums"
                />
              </Field>

              <SettingRow
                title="Don't leave single empty seats"
                description="Buyers are asked to move along when their choice would leave one seat empty on its own, unless there is no other way."
                checked={Boolean(seating.noSingles)}
                onCheckedChange={(noSingles) => patch({ noSingles })}
              />

              <SettingRow
                title="View from seat"
                description="Buyers can open a 3D view from a seat they've chosen. It's worked out from the map, and they're told it's for demonstration only."
                checked={Boolean(view.on)}
                onCheckedChange={(on) => setView({ on })}
              />
              {view.on && live ? (
                facing.length ? (
                  <Field label="What seats look at" hint="The centre of the map, or a stage or screen you've added to it.">
                    <Select value={facing.some((choice) => choice.id === view.focus) ? view.focus : facing[0].id} onValueChange={(focus) => setView({ focus })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {facing.map((choice) => (
                          <SelectItem key={choice.id} value={choice.id}>
                            {choice.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                ) : (
                  <p className="text-sm text-text-secondary">
                    This map has nothing for seats to look at yet, so buyers won&apos;t see the button. Add a stage or a screen to it on the venue first.
                  </p>
                )
              ) : null}
            </>
          ) : null}
        </div>
      </SectionCard>

      {seating.seatMapId && sections.length > 0 ? (
        <SectionTicketsCard key={mapId} sections={sections} live={live} seating={seating} tickets={tickets} patch={patch} />
      ) : null}

      {seating.seatMapId && (!live || !assignments) ? (
        <SectionCard title="Seats">
          {loading || refreshing || !mapSaved ? (
            <div className="flex h-40 items-center justify-center text-text-secondary">
              <LogoLoading size={40} />
            </div>
          ) : (
            <LoadError what="the seats" onRetry={reload} />
          )}
        </SectionCard>
      ) : null}

      {seating.seatMapId && live && assignments && seatedSections.length > 0 ? (
        <SeatsCard
          key={`${event.id}:${seating.seatMapId}`}
          event={event}
          seating={seating}
          patch={patch}
          tickets={tickets}
          data={seatData}
        />
      ) : null}
    </div>
  );
}

export default EventSeatingSection;
