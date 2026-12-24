"use client";

import React, { useDeferredValue, useMemo, useState } from "react";
import { Gift, Search } from "lucide-react";

import { Button, Input } from "@geiger/ui";

import { PanelHeading } from "./panel_parts";
import { buildSeatSearch, findSeats } from "./seat_search";
import { STATUS_WORDS, personOf } from "./seat_state";
import { seatName } from "./selection";

// Finds a seat by person or place, and gives away the chosen ones. `onPick` gets the seat clicked in the results.
export function OfficePanel({ index, facts, assignments, moving, chosenFree, working, onPick, onGive }) {
  const [query, setQuery] = useState("");
  const typed = useDeferredValue(query);
  const search = useMemo(() => buildSeatSearch(index, assignments), [index, assignments]);
  const { seats, more } = useMemo(() => findSeats(search, typed), [search, typed]);

  return (
    <div className="space-y-4">
      <PanelHeading
        title={moving ? "Find the new seat" : "Find a seat"}
        hint={moving ? "Pick a free or held seat on the map, or type its name." : "Click a seat on the map, or search for a person or a seat."}
      />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name, email or Orchestra F12"
          aria-label="Search seats"
          autoComplete="off"
          className="pl-9"
        />
      </div>

      {typed.trim() ? (
        <div aria-live="polite">
          {seats.length ? (
            <ul aria-label="Search results" className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {seats.map((seat) => {
                const status = facts.statusOf(seat);
                const taken = status === "sold" || status === "given";
                return (
                  <li key={seat.id}>
                    <button
                      type="button"
                      onClick={() => onPick(seat)}
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left outline-none transition-colors hover:bg-surface-active focus-visible:bg-surface-active"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-foreground">{seatName(index, seat)}</span>
                        {taken ? <span className="block truncate text-xs text-text-secondary">{personOf(facts.assignmentOf(seat))}</span> : null}
                      </span>
                      <span className="shrink-0 text-xs text-text-tertiary">{status === "house" ? "house seat" : STATUS_WORDS[status]}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-text-secondary">Nothing found. Try a name, an email or a seat such as Orchestra F12.</p>
          )}
          {more ? <p className="mt-2 text-xs text-text-tertiary">{more.toLocaleString("en-US")} more. Type a little more to narrow it down.</p> : null}
        </div>
      ) : null}

      {moving ? null : (
        <div className="border-t border-border pt-4">
          <Button
            size="sm"
            variant="outline"
            disabled={!chosenFree || working}
            onClick={onGive}
            className="w-full border-border bg-transparent text-foreground hover:bg-surface-active"
          >
            <Gift className="h-4 w-4" /> Give Away Chosen Seats
          </Button>
          <p className="mt-2 text-xs text-text-tertiary">To choose several, hold Shift and click them, or drag a box with Select.</p>
        </div>
      )}
    </div>
  );
}
