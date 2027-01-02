"use client";

import React, { useState } from "react";
import { Copy, Trash2 } from "lucide-react";

import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { SEAT_LEVELS } from "@/lib/seating/seat_view";
import { isTraced } from "@/lib/seating/traced";

import { NumberInput, SavedInput } from "./seat_map_fields";
import { SectionPhoto } from "./seat_map_photo";
import { RowSizes } from "./seat_map_row_sizes";
import { isUneven, parseAisles } from "./seat_map_rows";
import { seatsWord } from "./seat_map_words";

const sameList = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);
const whole = (text) => Math.max(0, Math.floor(Number(text) || 0));
const within = (text, most) => Math.min(most, Math.max(0, Number(text) || 0));
const degrees = (text) => (((Number(text) || 0) % 360) + 360) % 360;

export function CopyAndDelete({ what, onDuplicate, onDelete }) {
  return (
    <div className="flex items-center gap-1">
      <Button
        size="sm"
        variant="ghost"
        onClick={onDuplicate}
        aria-label={`Duplicate ${what}`}
        title="Duplicate (Ctrl+D)"
        className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
      >
        <Copy className="h-4 w-4" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={onDelete}
        aria-label={`Delete ${what}`}
        title="Delete (Del)"
        className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );
}

// Everything about one section. Boxes save when you leave them, each as one step to undo. Mount it with a key per section.
export function SectionPanel({ section, rows, seatCount, customLabels, venueId, edits, onDuplicate, onDelete }) {
  const [perRow, setPerRow] = useState(false);
  const layout = section.layout || {};
  const name = section.name || "section";
  const isGa = section.kind === "ga";
  const differs = perRow || isUneven(rows);

  const edit = (label, patch) => edits.editSections(`${label} ${name}`, [{ id: section.id, patch }]);
  const editLayout = (patch) => {
    const changed = Object.entries(patch).some(([key, value]) => (Array.isArray(value) ? !sameList(value, layout[key] || []) : value !== layout[key]));
    if (changed) edit("Change the layout of", { layout: patch });
  };
  const preview = (patch) => edits.preview(patch && [{ id: section.id, patch }]);
  // An emptied box keeps the saved count instead of clearing the section.
  const saveCount = (key) => (text) => whole(text) && editLayout({ [key]: whole(text) });

  return (
    <SectionCard title={section.name || "Section"} action={<CopyAndDelete what="section" onDuplicate={onDuplicate} onDelete={onDelete} />}>
      <div className="space-y-4">
        <Field label="Name">
          <SavedInput
            value={section.name}
            placeholder="e.g. Orchestra"
            onType={(text) => preview(text === null ? null : { name: text })}
            onSave={(text) => text.trim() && text.trim() !== section.name && edit("Rename", { name: text.trim() })}
          />
        </Field>

        <Field label="Type" hint="A GA zone sells by capacity and has no chairs.">
          <Select value={section.kind} onValueChange={(kind) => kind && edit("Change the type of", { kind })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="seated">Seated (individual chairs)</SelectItem>
              <SelectItem value="ga">General admission zone</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field label="Facing" hint="Degrees clockwise. 0 faces up; a bowl section is turned to face the field.">
          <NumberInput
            max={359}
            value={Math.round(section.rotation ?? 0)}
            onType={(text) => preview(text === null ? null : { rotation: degrees(text) })}
            onSave={(text) => degrees(text) !== section.rotation && edit("Turn", { rotation: degrees(text) })}
          />
        </Field>

        {isGa ? null : (
          <Field label="Height" hint="How high it stands in the view from a seat. Automatic goes by its name and what's in front of it.">
            <Select value={String(layout.level ?? "auto")} onValueChange={(level) => level && editLayout({ level: level === "auto" ? null : Number(level) })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automatic</SelectItem>
                {SEAT_LEVELS.map(({ value, label }) => (
                  <SelectItem key={value} value={String(value)}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}

        {isGa ? (
          <Field label="Capacity">
            <NumberInput
              value={section.capacity}
              onType={(text) => preview(text === null ? null : { capacity: whole(text) })}
              onSave={(text) => whole(text) !== section.capacity && edit("Change the capacity of", { capacity: whole(text) })}
            />
          </Field>
        ) : isTraced(section) ? (
          <p className="text-xs text-text-secondary">
            This section follows the venue&apos;s own plan, so its rows and seats are fixed. You can still move, turn and resize it.
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Rows">
                <NumberInput value={layout.rows ?? 0} onSave={saveCount("rows")} />
              </Field>
              {differs ? null : (
                <Field label="Seats per row">
                  <NumberInput value={layout.seatsPerRow ?? 0} onSave={saveCount("seatsPerRow")} />
                </Field>
              )}
            </div>

            {rows.length > 1 || differs ? (
              <RowSizes rows={rows} on={differs} onToggle={setPerRow} onSave={(rowCounts) => edit("Change the rows of", { layout: { rowCounts } })} />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Row labels">
                <Select value={layout.rowLabels || "alpha"} disabled={customLabels} onValueChange={(rowLabels) => rowLabels && editLayout({ rowLabels })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="alpha">A, B, C…</SelectItem>
                    <SelectItem value="numeric">1, 2, 3…</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="First row">
                <SavedInput value={layout.rowLabelStart ?? "A"} disabled={customLabels} onSave={(text) => editLayout({ rowLabelStart: text.trim() })} />
              </Field>
            </div>

            <Field
              label="Seat numbering"
              hint={
                customLabels
                  ? "These seats have their own row and seat labels, so the label settings are off."
                  : "Odd/even counts outward from the centre aisle, the American theatre convention."
              }
            >
              <Select value={layout.numbering || "continental"} disabled={customLabels} onValueChange={(numbering) => numbering && editLayout({ numbering })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="continental">Continental (1 → N across)</SelectItem>
                  <SelectItem value="odd-even">Odd / even from centre</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Curve" hint="Degrees of bow">
                <NumberInput max={90} value={layout.curve ?? 0} onSave={(text) => editLayout({ curve: within(text, 90) })} />
              </Field>
              <Field label="Rake" hint="Row spacing toward the back">
                <NumberInput max={100} value={layout.rake ?? 0} onSave={(text) => editLayout({ rake: within(text, 100) })} />
              </Field>
            </div>

            <Field label="Aisles after seat" hint="Comma-separated, e.g. 4, 8">
              <SavedInput
                value={(layout.aisleAfter || []).join(", ")}
                placeholder="none"
                onSave={(text) => editLayout({ aisleAfter: parseAisles(text) })}
              />
            </Field>
          </>
        )}

        <SectionPhoto section={section} venueId={venueId} edits={edits} />

        <p className="border-t border-border pt-3 text-xs tabular-nums text-text-secondary">
          {isGa ? `${section.capacity} capacity` : seatsWord(seatCount)}
        </p>
      </div>
    </SectionCard>
  );
}
