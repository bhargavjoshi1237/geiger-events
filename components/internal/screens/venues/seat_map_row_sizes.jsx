"use client";

import React, { useId } from "react";

import { Switch } from "@geiger/ui";
import { Field } from "@/components/internal/shared/screen_kit";

import { NumberInput } from "./seat_map_fields";
import { evenRows, isUneven, withRow } from "./seat_map_rows";

// "Different seats per row", with one box per row when it's on. `onSave` gets the whole list, one number per row.
export function RowSizes({ rows, on, onToggle, onSave }) {
  const id = useId();

  const toggle = (next) => {
    onToggle(next);
    if (!next && isUneven(rows)) onSave(evenRows(rows));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm font-medium text-muted-foreground">
            Different seats per row
          </label>
          <p id={`${id}-hint`} className="mt-0.5 text-xs text-text-tertiary">
            {on ? "Shorter rows sit centred. Turning this off fills every row to the longest one." : "Every row has the same number of seats."}
          </p>
        </div>
        <Switch id={id} aria-describedby={`${id}-hint`} checked={on} onCheckedChange={toggle} />
      </div>
      {on ? (
        <div role="group" aria-label="Seats in each row" className="grid max-h-64 grid-cols-3 gap-3 overflow-y-auto rounded-lg border border-border p-3">
          {rows.map((row, i) => (
            <Field key={`${i}-${row.label}`} label={`Row ${row.label}`}>
              <NumberInput
                min={1}
                value={row.count}
                onSave={(text) => {
                  const sizes = withRow(rows, i, text);
                  if (sizes) onSave(sizes);
                }}
              />
            </Field>
          ))}
        </div>
      ) : null}
    </div>
  );
}
