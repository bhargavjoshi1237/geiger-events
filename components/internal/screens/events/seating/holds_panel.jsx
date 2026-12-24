"use client";

import React from "react";
import { Pencil, Plus, Trash2, Undo2 } from "lucide-react";

import { Button } from "@geiger/ui";

import { KindRow, PanelHeading } from "./panel_parts";
import { PLAIN_HOLD, seatsWord } from "./seat_state";

export function HoldsPanel({ facts, plainColor, chosenFree, chosenHeld, working, onAdd, onEdit, onDelete, onHold, onRelease, onChoose }) {
  const canApply = chosenFree > 0 && !working;
  const choose = (id) => (facts.seatsByHold.get(id).length ? () => onChoose(facts.seatsByHold.get(id)) : null);

  return (
    <div className="space-y-4">
      <PanelHeading
        title="Holds"
        hint="Choose seats on the map, then hold them off sale. Holding seats again moves them."
        action={
          <Button size="sm" variant="outline" onClick={onAdd} className="border-border bg-transparent text-foreground hover:bg-surface-active">
            <Plus className="h-4 w-4" /> Add Hold
          </Button>
        }
      />

      <ul className="divide-y divide-border">
        {facts.holds.map((hold) => (
          <KindRow
            key={hold.id}
            name={hold.name}
            color={hold.color}
            detail={seatsWord(facts.seatsByHold.get(hold.id).length)}
            apply="Hold"
            applyLabel={`Hold under ${hold.name}`}
            canApply={canApply}
            onApply={() => onHold(hold)}
            onChoose={choose(hold.id)}
            menu={[
              { icon: Pencil, label: "Edit", onSelect: () => onEdit(hold) },
              { separator: true },
              { icon: Trash2, label: "Delete", destructive: true, disabled: working, onSelect: () => onDelete(hold) },
            ]}
          />
        ))}
        <KindRow
          name="Plain hold"
          color={plainColor}
          detail={seatsWord(facts.seatsByHold.get(PLAIN_HOLD).length)}
          note="Off sale, with no name."
          apply="Hold"
          applyLabel="Hold as a plain hold"
          canApply={canApply}
          onApply={() => onHold(null)}
          onChoose={choose(PLAIN_HOLD)}
        />
      </ul>

      <Button
        size="sm"
        variant="outline"
        disabled={!chosenHeld || working}
        onClick={onRelease}
        className="w-full border-border bg-transparent text-foreground hover:bg-surface-active"
      >
        <Undo2 className="h-4 w-4" /> Put Back on Sale
      </Button>
    </div>
  );
}
