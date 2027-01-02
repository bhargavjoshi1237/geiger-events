"use client";

import React, { useEffect, useState } from "react";
import { Armchair, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  EditorSectionHeader,
  SectionEmpty,
  Field,
  LoadError,
  SectionCard,
  SettingRow,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import {
  Button,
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
import { focusChoices } from "@/lib/seating/seat_view";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { listSeatMaps, listSections } from "@/lib/supabase/seat_maps";
import { getUser } from "@/lib/supabase/user";
import { createVenue, listVenues } from "@/lib/supabase/venues";
import { eventToVenue, eventVenueName, matchVenueForEvent } from "@/lib/venues/discovery";

import { SeatsCard } from "./seating/seats_card";
import { SectionTicketsCard } from "./seating/section_tickets_card";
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
const NO_PLAN = { mapId: "", sections: null };

// Seat maps hang off a saved venue, so a location that was only typed or searched is linked to one (or saved as one) here.
function NoVenue({ event, headerItem, onCommit, onPatch, onNavigate }) {
  const [busy, setBusy] = useState(false);
  const name = eventVenueName(event);
  const online = event?.city === "Remote";

  const linkVenue = async () => {
    setBusy(true);
    try {
      const venues = await listVenues(event.projectId);
      if (!venues) {
        toast.error("Couldn't check your saved venues. Try again.");
        return;
      }
      const existing = matchVenueForEvent(venues, event);
      let target = existing;
      if (!target) {
        const user = await getUser();
        target = await createVenue({
          id: crypto.randomUUID(),
          ...eventToVenue(event),
          projectId: event.projectId,
          createdBy: user?.id || null,
        });
      }
      if (!target) {
        toast.error("Couldn't save this location as a venue. Try again.");
        return;
      }
      if (!(await onCommit?.({ venueId: target.id }))) {
        onPatch?.({ venueId: null });
        return;
      }
      toast.success(existing ? `Linked to "${target.name}" in your Venues.` : `"${target.name}" saved to your Venues.`);
    } finally {
      setBusy(false);
    }
  };

  const copy = online
    ? { title: "This is an online event", description: "Assigned seats need a physical venue." }
    : name
      ? {
          title: `Set up seating at ${name}`,
          description: "Seat maps are kept with a saved venue, so this location is linked to the one in your Venues, or added if it's new.",
        }
      : { title: "Set a location first", description: "Seat maps belong to a venue. Add where this event is held, then come back here." };

  return (
    <>
      {headerItem ? (
        <EditorSectionHeader title={headerItem.label} description={headerItem.desc} />
      ) : null}
      <SectionEmpty
        icon={Armchair}
        title={copy.title}
        description={copy.description}
        action={
          online ? null : name ? (
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={busy}
              onClick={linkVenue}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Use This Location
            </Button>
          ) : (
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => onNavigate?.("location")}
            >
              Set Location
            </Button>
          )
        }
      />
    </>
  );
}

export function EventSeatingSection({ event, headerItem, onCommit, onPatch, onNavigate, onLeave }) {
  const { openVenueInTab } = useWorkspaceUrl();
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

  const changes = seatChangeSettings({ seating });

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
      <NoVenue event={event} headerItem={headerItem} onCommit={onCommit} onPatch={onPatch} onNavigate={onNavigate} />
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
        <SectionEmpty
          icon={Armchair}
          title="This venue has no seat maps"
          description="Build a seat map configuration on the venue (sections, rows and seats) then come back to attach it to this event."
          action={
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => {
                const open = () => openVenueInTab?.(event.venueId, "Venues", "seatmaps");
                if (onLeave) onLeave(open);
                else open();
              }}
            >
              Build A Seat Map
            </Button>
          }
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
                <SelectValue placeholder="No seating: sell general admission" />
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
                      Map first: the section sets the price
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
