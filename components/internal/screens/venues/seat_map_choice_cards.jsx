"use client";

import React from "react";
import { Trash2, Undo2, X, ZoomIn } from "lucide-react";

import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { MAX_NOTE } from "@/lib/seating/seat_rules";
import { cn } from "@/lib/utils";

import { NumberInput, SavedInput } from "./seat_map_fields";
import { REMOVED, SEAT_KINDS } from "./seat_map_kinds";
import { sharedValue, turnTogether } from "./seat_map_picks";
import { CopyAndDelete } from "./seat_map_section_panel";
import { describeSeats, seatsWord, sectionsWord } from "./seat_map_words";

// The type and note of the chosen chairs, and taking them off the map.
export function SeatsCard({ seats, edits, onRemove, onClear }) {
  const removed = seats.filter((seat) => !seat.active);
  const gone = removed.length === seats.length;
  const kind = sharedValue(seats, "kind");
  const note = sharedValue(seats, "note");
  const ids = seats.map((seat) => seat.id);
  const saveNote = (text) => edits.editSeats(`${text ? "Change" : "Clear"} the note on ${seatsWord(ids.length)}`, ids, { note: text });

  return (
    <SectionCard
      title="Seats"
      action={
        <Button size="sm" variant="ghost" onClick={onClear} className="text-muted-foreground hover:bg-surface-active hover:text-foreground">
          <X className="h-4 w-4" /> Clear
        </Button>
      }
    >
      <div className="space-y-4">
        <p aria-live="polite" className="text-sm text-foreground">
          {describeSeats(seats)}
          <span className="mt-0.5 block text-xs tabular-nums text-text-secondary">{seatsWord(seats.length)} chosen</span>
        </p>

        {gone ? null : (
          <>
            <Field label="Seat type" hint="House seats are kept back for you to give out.">
              <Select
                value={kind ?? ""}
                onValueChange={(next) => next && edits.editSeats(`Change the type of ${seatsWord(ids.length)}`, ids, { kind: next })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Several types" />
                </SelectTrigger>
                <SelectContent>
                  {SEAT_KINDS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Note" hint="Buyers see this note when they choose the seat.">
              <SavedInput
                value={note ?? ""}
                maxLength={MAX_NOTE}
                placeholder={note === null ? "Several notes" : "e.g. Pillar on the left"}
                onSave={(text) => text.trim() !== note && saveNote(text.trim())}
              />
            </Field>
            {note === null ? (
              <Button size="sm" variant="ghost" onClick={() => saveNote("")} className="text-muted-foreground hover:bg-surface-active hover:text-foreground">
                Clear All Notes
              </Button>
            ) : null}
          </>
        )}

        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs text-text-tertiary">
            {gone
              ? "Removed from the map. Buyers see a gap here, and the seats around it keep their numbers."
              : "Removing a seat leaves a gap, such as for a pillar or a camera. The seats around it keep their numbers."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {removed.length ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => edits.showSeats(`Put back ${seatsWord(removed.length)}`, removed.map((seat) => seat.id), true)}
                className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
              >
                <Undo2 className="h-4 w-4" /> Put Back {seatsWord(removed.length, "Seat")}
              </Button>
            ) : null}
            {gone ? null : (
              <Button
                size="sm"
                variant="ghost"
                onClick={onRemove}
                title="Remove (Del)"
                className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
              >
                <Trash2 className="h-4 w-4" /> Remove {seatsWord(seats.length - removed.length, "Seat")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

// What the colours mean, and how to choose chairs.
export function SeatLegend({ onZoom }) {
  return (
    <SectionCard title="Seat legend">
      <ul className="space-y-2 text-xs text-text-secondary">
        {[...SEAT_KINDS, REMOVED].map((kind) => (
          <li key={kind.value} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn("h-2.5 w-2.5 rounded-full border", kind.dot)} />
            {kind.label}
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-3 border-t border-border pt-3">
        <p className="text-xs text-text-tertiary">
          <span className="pointer-coarse:hidden">
            Click a seat to change its type, add a note or remove it. Hold Shift to choose more, or to drag a box around them.
          </span>
          <span className="hidden pointer-coarse:inline">
            Tap a seat to change its type, add a note or remove it. To choose more, turn on Select, then tap seats or drag a box around them.
          </span>
        </p>
        <Button size="sm" variant="ghost" onClick={onZoom} className="text-muted-foreground hover:bg-surface-active hover:text-foreground">
          <ZoomIn className="h-4 w-4" /> Zoom To Seats
        </Button>
      </div>
    </SectionCard>
  );
}

// Several sections at once.
export function GroupPanel({ sections, seatCount, ar, edits, onDuplicate, onDelete }) {
  const turned = (text) => turnTogether(sections, (Number(text) || 0) % 360, ar);

  const standing = sections.reduce((sum, section) => sum + (section.kind === "ga" ? Number(section.capacity) || 0 : 0), 0);
  return (
    <SectionCard title={sectionsWord(sections.length)} action={<CopyAndDelete what={sectionsWord(sections.length)} onDuplicate={onDuplicate} onDelete={onDelete} />}>
      <p aria-live="polite" className="text-sm tabular-nums text-foreground">
        {seatsWord(seatCount)}
        {standing ? `, ${standing.toLocaleString("en-US")} standing` : ""}
      </p>
      <Field label="Turn by" hint="Degrees clockwise, all around the middle of the group. Use a minus to turn the other way." className="mt-4">
        <NumberInput
          min={-359}
          max={359}
          value={0}
          onSave={(text) => (Number(text) || 0) % 360 && edits.editSections(`Turn ${sectionsWord(sections.length)}`, turned(text))}
        />
      </Field>
      <p className="mt-4 text-xs text-text-tertiary">Drag any of them to move them all. Shift and click a section to add it or take it out.</p>
    </SectionCard>
  );
}
