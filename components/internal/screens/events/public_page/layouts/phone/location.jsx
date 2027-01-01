"use client";

import { useMemo } from "react";

import { splitDash } from "@/lib/events/phone_layout";
import { cn } from "@/lib/utils";

import {
  AROUND_VENUE_GROUPS,
  EventMap,
  GETTING_THERE_GROUPS,
  WeatherCard,
  flattenPlaces,
} from "../../../event_map";
import { useEventPin } from "../../../page_blocks";
import { Fold, Heading } from "./kit";

// Past this a walking time stops being a direction anyone would follow.
const WALKABLE_MIN = 30;

function Place({ place, brief }) {
  return (
    <div className="flex justify-between gap-4 py-[7px]">
      <span className="min-w-0">
        <span className="block text-foreground">{splitDash(place.name).filter(Boolean).join(", ")}</span>
        {!brief && place.detail ? <span className="block text-sm leading-5">{place.detail}</span> : null}
      </span>
      {Number(place.walkMin) <= WALKABLE_MIN ? (
        <span className="shrink-0 tabular-nums text-foreground">{place.walkMin} min walk</span>
      ) : null}
    </div>
  );
}

const MAP_HEIGHTS = { small: "h-44", medium: "h-72", large: "h-[420px]" };

export function LocationSection({ event, title, note, map = "medium" }) {
  const m = event.map || {};
  const remote = event.city === "Remote";
  const { pin, autoCenter } = useEventPin(event);
  // Parking is what a map answers at this size; every other place is listed below it.
  const pins = useMemo(() => {
    const key = event.map?.nearbyParking?.length ? "nearbyParking" : "nearbyTransit";
    return flattenPlaces({ [key]: event.map?.[key] || [] });
  }, [event.map]);

  const transit = m.nearbyTransit || [];
  const parking = m.nearbyParking || [];
  const others = [...GETTING_THERE_GROUPS, ...AROUND_VENUE_GROUPS].filter(
    (g) => !["nearbyTransit", "nearbyParking"].includes(g.key) && m[g.key]?.length,
  );
  const address = event.address || event.city || "";
  const brief = map === "address";
  const destination = pin ? `${pin.lat},${pin.lng}` : address;

  if (remote) {
    return (
      <>
        <Heading note={note}>{title}</Heading>
        <p className="px-5 pt-3 text-base leading-6 text-text-secondary">
          <span data-text="location" className="block font-semibold text-foreground">{event.venue}</span>
          <span data-text="location-details" className="block">Online, link sent after registration</span>
        </p>
      </>
    );
  }

  return (
    <>
      <Heading note={note}>{title}</Heading>
      {brief ? null : (
        <div data-part="map" className="pt-[18px]">
          <EventMap
            still
            coords={pin}
            places={pins}
            fallbackCenter={autoCenter}
            fitRadiusKm={3}
            label={event.venue || event.name || "Venue"}
            address={address}
            className={cn(MAP_HEIGHTS[map], "rounded-none border-0")}
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-4 px-5 pb-4 pt-[18px]">
        <p className="min-w-0 text-base leading-[23px] text-text-secondary">
          <span data-text="location" className="block font-semibold text-foreground">{event.venue}</span>
          {event.location?.room ? <span data-text="location-details" className="block">{event.location.room}</span> : null}
          <span data-text="location-details" className="block">{address}</span>
        </p>
        {destination ? (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-11 shrink-0 items-center border border-border-strong px-4 text-[15px] font-semibold text-foreground"
            style={{ borderRadius: "var(--ev-radius-button, 8px)" }}
          >
            <span data-text="location-details">Directions</span>
          </a>
        ) : null}
      </div>
      {brief ? null : (
        <div className="px-5">
          <div data-part="weather"><WeatherCard coords={pin || autoCenter} date={event.date} className="border-t border-border py-4" /></div>
          <div data-closing className="border-b border-border">
            {transit.length || m.transport ? (
              <div data-part={m.transport ? undefined : "nearby"}>
                <Fold open title={transit.length ? "Public transport" : "Getting there"}>
                  <div data-part="nearby">
                    {transit.map((p) => (
                      <Place key={`${p.name}-${p.lat}`} place={p} />
                    ))}
                  </div>
                  {m.transport ? <p className="pt-2.5">{m.transport}</p> : null}
                </Fold>
              </div>
            ) : null}
            {parking.length || m.parking ? (
              <div data-part={m.parking ? undefined : "nearby"}>
                <Fold title="Parking" note={parking.length ? <span data-part="nearby">{parking.length} nearby</span> : ""}>
                  {m.parking ? <p className="pb-2">{m.parking}</p> : null}
                  <div data-part="nearby">
                    {parking.map((p) => (
                      <Place key={`${p.name}-${p.lat}`} place={p} />
                    ))}
                  </div>
                </Fold>
              </div>
            ) : null}
            {others.map((g) => (
              <div key={g.key} data-part="nearby">
                <Fold title={g.label} note={`${m[g.key].length} nearby`}>
                  {m[g.key].map((p) => (
                    <Place key={`${p.name}-${p.lat}`} place={p} brief={g.key !== "nearbyTaxi"} />
                  ))}
                </Fold>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
