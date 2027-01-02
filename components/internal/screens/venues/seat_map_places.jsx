"use client";

import { useRef, useState } from "react";
import { MapPinPlus, Search, Trash2 } from "lucide-react";

import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui";
import { PlaceArea, PlaceIcon, PlaceMarker } from "@/components/internal/shared/place_mark";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { rotateUnits } from "@/lib/seating/geometry";
import { findKinds, MAX_PLACES, normalizePlace, placeKind, placeName } from "@/lib/seating/places";
import { cn } from "@/lib/utils";

// Gates, exits, washrooms, stages and the rest of what's on a seat map besides its seats.

export function AddPlaceMenu({ onAdd, full }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const groups = findKinds(text);
  const add = (kind) => {
    setOpen(false);
    setText("");
    onAdd(kind);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          disabled={full}
          title={full ? `A map can have up to ${MAX_PLACES} places.` : undefined}
          className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
        >
          <MapPinPlus className="h-4 w-4" /> Add Place
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] p-0">
        <div className="relative border-b border-border p-2">
          <Search className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && groups.length) add(groups[0].kinds[0].kind);
            }}
            placeholder="Search gates, washrooms, parking"
            aria-label="Search places"
            className="pl-9"
          />
        </div>
        <div className="scrollbar-subtle max-h-80 space-y-3 overflow-y-auto p-3">
          {groups.map((group) => (
            <section key={group.key}>
              <h4 className="px-2 pb-1 text-xs font-medium text-text-secondary">{group.label}</h4>
              <ul className="grid grid-cols-2">
                {group.kinds.map(({ kind, label }) => (
                  <li key={kind}>
                    <button
                      type="button"
                      onClick={() => add(kind)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <PlaceIcon kind={kind} className="h-4 w-4 text-text-secondary" />
                      <span className="truncate">{label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {groups.length ? null : <p className="px-2 py-4 text-center text-sm text-text-secondary">Nothing matches “{text}”.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const DRAG_SLOP = 4;
const NUDGES = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] };

// The places on the editor's map, to drag, resize and pick. `toDelta` turns pixels into percent of the canvas at the current zoom.
export function EditablePlaces({ places, view, ar, selectedId, onSelect, onChange, onDelete, toDelta }) {
  const gesture = useRef(null);
  // What the one being dragged looks like until it's let go.
  const [moving, setMoving] = useState(null);

  const start = (event, place, mode) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    gesture.current = { place, mode, x: event.clientX, y: event.clientY, next: null };
    onSelect(place.id);
  };

  const move = (event) => {
    const drag = gesture.current;
    if (!drag) return;
    const [px, py] = [event.clientX - drag.x, event.clientY - drag.y];
    if (!drag.next && Math.hypot(px, py) < DRAG_SLOP) return;
    const by = toDelta(px, py);
    const { place } = drag;
    let patch = { x: place.x + by.x, y: place.y + by.y };
    if (drag.mode === "resize") {
      // It grows from its middle, along its own sides.
      const own = rotateUnits(by.x * ar, by.y, 0, 0, -place.rotation);
      patch = { width: Math.max(0.5, place.width + (own.x * 2) / ar), height: Math.max(0.5, place.height + own.y * 2) };
    }
    drag.next = normalizePlace({ ...place, ...patch });
    setMoving(drag.next);
  };

  const finish = () => {
    const next = gesture.current?.next;
    gesture.current = null;
    setMoving(null);
    // Only where it is and how big: a name typed just before the drag is saved on its own.
    if (next) onChange(next.id, { x: next.x, y: next.y, ...(next.width ? { width: next.width, height: next.height } : {}) });
  };

  return places.map((saved) => {
    const place = moving?.id === saved.id ? moving : saved;
    const area = Boolean(placeKind(place.kind)?.size);
    const selected = place.id === selectedId;
    return (
      <div
        key={place.id}
        data-place={place.id}
        role="button"
        tabIndex={0}
        aria-label={placeName(place)}
        aria-pressed={selected}
        title={placeName(place)}
        onPointerDown={(e) => start(e, saved, "move")}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") onSelect(place.id);
          else if (e.key === "Delete" || e.key === "Backspace") onDelete(place.id);
          else if (NUDGES[e.key]) onChange(place.id, { x: place.x + NUDGES[e.key][0], y: place.y + NUDGES[e.key][1] });
          else return;
          e.preventDefault();
        }}
        className={cn(
          "pointer-events-auto absolute z-10 flex cursor-move touch-none items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          selected && "z-20 ring-2 ring-primary",
        )}
        style={{
          left: `${((place.x * ar - view.xMin) / view.spanX) * 100}%`,
          top: `${((place.y - view.yMin) / view.spanY) * 100}%`,
          width: area ? `${((place.width * ar) / view.spanX) * 100}%` : undefined,
          height: area ? `${(place.height / view.spanY) * 100}%` : undefined,
          transform: "translate(-50%, -50%)",
        }}
      >
        {area ? <PlaceArea place={place} /> : <PlaceMarker place={place} />}
        {area && selected ? (
          <span
            role="presentation"
            onPointerDown={(e) => start(e, saved, "resize")}
            className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-se-resize rounded-sm border border-primary bg-background"
          />
        ) : null}
      </div>
    );
  });
}

// One number, saved when you leave the box.
function NumberField({ label, hint, value, onSave, ...props }) {
  const [draft, setDraft] = useState(null);
  return (
    <Field label={label} hint={hint}>
      <Input
        type="number"
        inputMode="numeric"
        value={draft ?? Math.round(value * 10) / 10}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== "" && Number(draft) !== value) onSave(Number(draft));
          setDraft(null);
        }}
        className="tabular-nums"
        {...props}
      />
    </Field>
  );
}

// The chosen place's details. Give it the place's id as its key, so a name being typed never lands on another one.
export function PlacePanel({ place, onChange, onDelete }) {
  // What's being typed; null shows the saved name, so undo reaches the box too.
  const [name, setName] = useState(null);
  const known = placeKind(place.kind);
  return (
    <SectionCard
      title={placeName(place)}
      action={
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Delete ${placeName(place)}`}
          className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Type">
          <Select value={place.kind} onValueChange={(kind) => onChange({ kind })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {findKinds().map((group) => (
                <SelectGroup key={group.key}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.kinds.map(({ kind, label }) => (
                    <SelectItem key={kind} value={kind}>
                      <PlaceIcon kind={kind} /> {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Name" hint="Shown on the map. Leave it empty to show just the icon.">
          <Input
            value={name ?? place.label}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (name !== null && name.trim() !== place.label) onChange({ label: name.trim() });
              setName(null);
            }}
            placeholder={known?.label}
          />
        </Field>
        {known?.size ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberField label="Width %" min={0.5} max={100} step={0.5} value={place.width} onSave={(width) => onChange({ width })} />
              <NumberField label="Height %" min={0.5} max={100} step={0.5} value={place.height} onSave={(height) => onChange({ height })} />
            </div>
            <NumberField label="Turn" hint="Degrees clockwise." min={0} max={359} value={place.rotation} onSave={(rotation) => onChange({ rotation })} />
          </>
        ) : null}
      </div>
    </SectionCard>
  );
}

// Everything on the map that isn't a seat, to find and pick without hunting for it.
export function PlacesCard({ places, onSelect }) {
  return (
    <SectionCard title="Places" description="Gates, exits, washrooms, parking and stages. Buyers see them on the seat map.">
      {places.length ? (
        <ul className="scrollbar-subtle -mx-2 max-h-72 overflow-y-auto">
          {places.map((place) => (
            <li key={place.id}>
              <button
                type="button"
                onClick={() => onSelect(place.id)}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <PlaceIcon kind={place.kind} className="h-4 w-4 text-text-secondary" />
                <span className="min-w-0 flex-1 truncate">{placeName(place)}</span>
                {place.label ? <span className="shrink-0 text-xs text-text-tertiary">{placeKind(place.kind).label}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-secondary">None yet. Use Add Place above the map, then drag it to where it is.</p>
      )}
    </SectionCard>
  );
}
