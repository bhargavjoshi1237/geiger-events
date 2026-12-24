"use client";

import React from "react";
import { Eraser, Pencil, Plus, Trash2 } from "lucide-react";

import { Button } from "@geiger/ui";

import { KindRow, PanelHeading } from "./panel_parts";
import { NOT_FOR_SALE, seatsWord } from "./seat_state";

const sales = ({ seats, sold }) => `${seatsWord(seats)} · ${sold.toLocaleString("en-US")} sold`;

function warningFor(names, seats) {
  if (!names.length) return seats ? "No tickets chosen, so these seats can't be bought." : "No tickets chosen yet.";
  return seats ? "" : "No seats painted yet.";
}

export function LevelsPanel({ facts, ticketNames, chosen, chosenInLevel, working, onAdd, onEdit, onDelete, onPaint, onClear, onChoose }) {
  const plain = [...facts.plainCounts].sort((a, b) => b[1].seats - a[1].seats);

  return (
    <div className="space-y-4">
      <PanelHeading
        title="Price levels"
        hint="Choose seats on the map, then paint them with a level."
        action={
          <Button size="sm" variant="outline" onClick={onAdd} className="border-border bg-transparent text-foreground hover:bg-surface-active">
            <Plus className="h-4 w-4" /> Add Level
          </Button>
        }
      />

      {facts.levels.length ? (
        <ul className="divide-y divide-border">
          {facts.levels.map((level) => {
            const names = level.ticketIds.map((id) => ticketNames.get(id)).filter(Boolean);
            const covered = facts.levelCounts.get(level.id);
            return (
              <KindRow
                key={level.id}
                name={level.name}
                color={level.color}
                detail={sales(covered)}
                note={names.join(", ")}
                warning={warningFor(names, covered.seats)}
                apply="Paint"
                applyLabel={`Paint ${level.name}`}
                canApply={chosen.size > 0 && !working}
                onApply={() => onPaint(level)}
                onChoose={covered.seats ? () => onChoose(level) : null}
                menu={[
                  { icon: Pencil, label: "Edit", onSelect: () => onEdit(level) },
                  { separator: true },
                  { icon: Trash2, label: "Delete", destructive: true, disabled: working, onSelect: () => onDelete(level) },
                ]}
              />
            );
          })}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-text-secondary">
          No levels yet, so every seat sells its section&apos;s ticket. Add one to sell seats at their own price, or under several tickets such as Adult and Child.
        </p>
      )}

      {facts.levels.length ? (
        <Button
          size="sm"
          variant="outline"
          disabled={!chosenInLevel || working}
          onClick={onClear}
          className="w-full border-border bg-transparent text-foreground hover:bg-surface-active"
        >
          <Eraser className="h-4 w-4" /> Take Out of Level
        </Button>
      ) : null}

      {plain.length ? (
        <div className="border-t border-border pt-4">
          <p className="text-xs font-medium text-foreground">Seats in no level</p>
          <ul className="mt-2 space-y-1.5 text-xs text-text-secondary">
            {plain.map(([ticketId, covered]) => (
              <li key={ticketId} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{ticketId === NOT_FOR_SALE ? "Not for sale: no ticket" : `Sell ${ticketNames.get(ticketId)}, from their section`}</span>
                <span className="shrink-0 tabular-nums">{ticketId === NOT_FOR_SALE ? seatsWord(covered.seats) : sales(covered)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
