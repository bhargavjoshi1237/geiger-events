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
import { seatChangeSettings } from "@/lib/seating/seat_change";
import { listSeatMaps } from "@/lib/supabase/seat_maps";

import { SeatsCard } from "./seating/seats_card";
import { useSeatingData } from "./seating/use_seating_data";

const DEFAULT_SEATING = {
  seatMapId: "",
  mode: "map-first",
  sectionTiers: {},
  // Empty follows the project's hold time.
  holdMinutes: null,
};

const NONE = "__none__";
const NO_TICKETS = [];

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

  const changes = seatChangeSettings({ seating });

  const patch = async (partial) => {
    const next = { ...seating, ...partial };
    setSeating(next);
    const ok = await saveSeating(next);
    // What didn't save can't stay on screen: seats would be painted with a level nobody else can see.
    if (!ok) setSeating(seating);
    return ok;
  };

  const setSectionTier = (sectionId, ticketId) => {
    const nextTiers = { ...(seating.sectionTiers || {}) };
    if (ticketId === NONE) delete nextTiers[sectionId];
    else nextTiers[sectionId] = ticketId;
    patch({ sectionTiers: nextTiers });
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

  const sections = live?.sections ?? [];
  const seatedSections = sections.filter((s) => s.kind !== "ga");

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
                hint="Map-first prices by section; type-first keeps the ticket picker and adds a seat step."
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

              <Field label="Hold seats for" hint="Minutes a seat stays reserved while a buyer pays. Empty uses the project's time, 10 unless you changed it.">
                <Input
                  type="number"
                  min={1}
                  max={60}
                  inputMode="numeric"
                  placeholder="Project default"
                  value={seating.holdMinutes ?? ""}
                  onChange={(e) => setSeating({ ...seating, holdMinutes: Number(e.target.value) || null })}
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
                title="Let buyers change their seats"
                description="From their account, buyers can move to other open seats and pay the difference by card. Orders paid in parts, group orders and bundles still go through you."
                checked={changes.enabled}
                onCheckedChange={(enabled) => patch({ changes: { ...changes, enabled } })}
              />

              {changes.enabled ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="When the new seat costs less">
                    <Select value={changes.cheaper} onValueChange={(cheaper) => patch({ changes: { ...changes, cheaper } })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="no">Don&apos;t allow it</SelectItem>
                        <SelectItem value="keep">Allow it, no money back</SelectItem>
                        <SelectItem value="refund">Allow it and refund the difference</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Stop changes" hint="Days before the event starts. 0 allows them until it starts.">
                    <Input
                      type="number"
                      min={0}
                      max={365}
                      inputMode="numeric"
                      value={seating.changes?.cutoffDays ?? changes.cutoffDays}
                      onChange={(e) => setSeating({ ...seating, changes: { ...changes, cutoffDays: e.target.value } })}
                      onBlur={() => patch({ changes })}
                      className="tabular-nums"
                    />
                  </Field>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </SectionCard>

      {seating.seatMapId && sections.length > 0 ? (
        <SectionCard
          title="Section pricing"
          description="Map each section to one of this event's tickets. Unmapped sections aren't sellable, except for seats in a price level."
        >
          {tickets.length === 0 ? (
            <p className="text-sm text-text-secondary">
              Add Tickets on the Tickets tab first, then map them to sections here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {sections.map((section) => (
                <li key={section.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {section.name}
                    </span>
                    <span className="text-xs text-text-secondary">
                      {section.kind === "ga" ? `GA zone · ${section.capacity} capacity` : "Seated"}
                    </span>
                  </div>
                  <div className="w-56 shrink-0">
                    <Select
                      value={seating.sectionTiers?.[section.id] || NONE}
                      onValueChange={(v) => setSectionTier(section.id, v)}
                    >
                      <SelectTrigger aria-label={`Ticket type for ${section.name}`}>
                        <SelectValue placeholder="Not sellable" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Not sellable</SelectItem>
                        {tickets.map((ticket) => (
                          <SelectItem key={ticket.id} value={ticket.id}>
                            {ticket.name || "Untitled ticket"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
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
