"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArmchairIcon,
  ArrowLeft,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";

import {
  EmptyState,
  Field,
  SectionCard,
  StatsBar,
} from "@/components/internal/shared/screen_kit";
import { MapField } from "@/components/internal/shared/map_field";
import { VenueChart } from "@/components/internal/shared/venue_chart";
import { MapFloorPanel } from "@/components/internal/shared/map_floor_panel";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  LogoLoading,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@geiger/ui";
import { cn } from "@/lib/utils";
import { generateSeats, sectionSeatCount } from "@/lib/seating/generate";
import { isTraced } from "@/lib/seating/traced";
import { aspectRatio } from "@/lib/seating/geometry";
import { measureSeatPitch } from "@/lib/seating/viewport";
import { parseManifest } from "@/lib/seating/csv";
import { BOWL_SHAPES, bowlSeatCount, planBowl, suggestField } from "@/lib/seating/bowl";
import { hasCustomLabels } from "@/lib/seating/reconcile";
import {
  createBowl,
  createSection,
  deleteSection,
  getSeatMap,
  importManifest,
  rebuildMapSeats,
  saveSectionSeats,
  updateSeat,
  updateSeatMap,
  updateSection,
} from "@/lib/supabase/seat_maps";
import { uploadVenueImage } from "@/lib/supabase/storage";
import { MAX_PLACES, normalizePlace, normalizePlaces } from "@/lib/seating/places";
import { SEAT_LEVELS } from "@/lib/seating/seat_view";

import { AddPlaceMenu, EditablePlaces, PlacePanel, PlacesCard } from "./seat_map_places";

// Canvas editor for one seat map configuration. Sections are percent-positioned
// blocks dragged onto the floor — the same interaction the conference floor plan
// uses for booths. A section's chairs are generated from its layout parameters;
// selecting a section drills into its seats, mirroring how buyers see the map.

const SEAT_KIND_CYCLE = ["standard", "wheelchair", "companion", "obstructed", "house"];

const SEAT_KIND_STYLE = {
  standard: "bg-surface-strong border-border-strong",
  wheelchair: "bg-sky-400/30 border-sky-400/50",
  companion: "bg-sky-400/15 border-sky-400/30",
  obstructed: "bg-amber-400/20 border-amber-400/40",
  house: "bg-violet-400/20 border-violet-400/40",
};

// The same five kinds for the canvas, which cannot resolve a class name. Keep
// in step with SEAT_KIND_STYLE above.
const SEAT_KIND_HEX = {
  standard: "#6b7280",
  wheelchair: "#38bdf8",
  companion: "#7dd3fc",
  obstructed: "#fbbf24",
  house: "#a78bfa",
};

// A stable identity for "this section has no chairs to show", so the chart
// isn't handed a fresh array on every render.
const EMPTY_SEATS = [];

// How to free a seat that blocks an edit; ends every "locked" message.
const FREE_SEATS = "Cancel those orders, or release the held seats in the event's box office, then try again.";

// A section's box, in percent of the ELEMENT, for the window currently drawn.
// This is what keeps the draggable overlay sitting exactly on the block the
// canvas painted underneath it.
function boxInWindow(section, window_, ar) {
  if (!window_?.spanX || !window_?.spanY) return null;
  const x = (Number(section.x) || 0) * ar;
  const y = Number(section.y) || 0;
  const width = (Number(section.width) || 0) * ar;
  const height = Number(section.height) || 0;
  return {
    left: ((x - window_.xMin) / window_.spanX) * 100,
    top: ((y - window_.yMin) / window_.spanY) * 100,
    width: (width / window_.spanX) * 100,
    height: (height / window_.spanY) * 100,
  };
}

const DEFAULT_LAYOUT = {
  rows: 8,
  seatsPerRow: 12,
  rowLabels: "alpha",
  rowLabelStart: "A",
  numbering: "continental",
  curve: 0,
  rake: 0,
  aisleAfter: [],
};

const clampPos = (n) => Math.max(0, Math.min(96, n));
const clampSize = (n) => Math.max(4, Math.min(100, n));

// "4, 8" -> [4, 8]; tolerates spaces and stray separators.
const parseAisles = (text) =>
  String(text || "")
    .split(/[,\s]+/)
    .map((v) => Number.parseInt(v, 10))
    .filter((n) => Number.isFinite(n) && n > 0);

function ImportDialog({ open, onOpenChange, onImport }) {
  const [text, setText] = useState("");
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);

  const close = (next) => {
    if (!next) {
      setText("");
      setErrors([]);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    const parsed = parseManifest(text);
    // Errors render in the dialog, not a toast — a 40-row list must stay readable.
    setErrors(parsed.errors);
    if (!parsed.sections.length) return;
    setBusy(true);
    const ok = await onImport(parsed);
    setBusy(false);
    if (ok) close(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden bg-background p-0">
        <DialogHeader className="space-y-1 border-b border-border p-5 text-left">
          <DialogTitle className="text-base">Import a seat manifest</DialogTitle>
          <DialogDescription className="text-xs">
            Paste a CSV with <code>section, row, seat</code> columns (an optional{" "}
            <code>kind</code> column marks wheelchair, companion, obstructed or house
            seats). Positions are generated for you.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 p-5">
          <Field label="CSV" hint="Exports from most box-office systems work as-is.">
            <Textarea
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"section,row,seat\nOrchestra,A,1\nOrchestra,A,2"}
              className="font-mono text-xs"
            />
          </Field>
          {errors.length > 0 ? (
            <div className="max-h-40 overflow-y-auto rounded-lg border border-red-500/20 bg-red-500/5 p-3">
              <p className="mb-1 text-xs font-medium text-red-600 dark:text-red-400">
                {errors.length} problem{errors.length > 1 ? "s" : ""} found
              </p>
              <ul className="space-y-0.5 text-xs text-text-secondary">
                {errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <DialogFooter className="border-t border-border bg-surface-subtle/40 px-5 py-4">
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => close(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || !text.trim()}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={submit}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {busy ? "Importing…" : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// A miniature of exactly what will be written: the same percent geometry, the
// same CSS rotation, on a box with the map's own aspect ratio. Seeing the ring
// before committing is the difference between "generate and hope" and a
// deliberate choice, and it makes any future layout bug obvious at a glance.
function BowlPreview({ drafts, field, aspect }) {
  return (
    <div
      className="relative w-full overflow-hidden rounded-lg border border-border bg-background"
      style={{ aspectRatio: aspect }}
      aria-hidden="true"
    >
      <MapField field={field} />
      {drafts.map((s) => (
        <span
          key={`${s.name}-${s.sortOrder}`}
          className="absolute rounded-[1px] border border-sky-400/40 bg-sky-400/15"
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: `${s.width}%`,
            height: `${s.height}%`,
            transform: s.rotation ? `rotate(${s.rotation}deg)` : undefined,
          }}
        />
      ))}
    </div>
  );
}

// Lay a whole bowl out in one go. Everything here is a preview over the pure
// generator — nothing is written until the organiser confirms, and the shape
// and seat count are shown first because a two-tier arena is tens of thousands
// of rows.
function BowlDialog({ open, onOpenChange, field, aspect, onGenerate, hasSections }) {
  const [draft, setDraft] = useState({
    shape: "oval",
    tiers: 2,
    perSide: 6,
    tierDepth: 10,
    rows: 12,
    seatsPerRow: 14,
    tables: 16,
    seatsPerTable: 10,
  });
  const [busy, setBusy] = useState(false);

  // A bowl is defined around its centre feature, so laying one out means
  // placing that too. A fresh map still carries the legacy proscenium strip
  // pinned to the top edge, which no ring can surround — left alone, every
  // generated bowl collapsed into a sliver in the corner.
  const suggested = useMemo(() => suggestField(draft.shape, field), [draft.shape, field]);
  const currentFits = useMemo(
    () => planBowl({ ...draft, field, aspect }).fits,
    [draft, field, aspect],
  );
  const [repositionChoice, setRepositionChoice] = useState(null);
  // Defaults to on whenever the feature where it stands can't host this shape,
  // and stays wherever the organiser puts it once they've decided.
  const reposition = repositionChoice ?? !currentFits;
  const usedField = reposition ? suggested : field;

  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));
  const num = (key) => (e) => set(key)(Number(e.target.value) || 0);

  const plan = useMemo(
    () => planBowl({ ...draft, field: usedField, aspect }),
    [draft, usedField, aspect],
  );
  const preview = plan.drafts;
  const isRounds = draft.shape === "rounds";
  const trimmed = !isRounds && plan.tiers < plan.requestedTiers;

  const submit = async () => {
    setBusy(true);
    const ok = await onGenerate(preview, reposition ? usedField : null);
    setBusy(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto bg-background">
        <DialogHeader>
          <DialogTitle>Generate the bowl</DialogTitle>
          <DialogDescription>
            Lay sections around the central feature, then drag any of them to match the real
            venue. Import a CSV manifest afterwards to fill in the real row and seat labels.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <BowlPreview drafts={preview} field={usedField} aspect={aspect} />
          <Field label="Shape" hint={BOWL_SHAPES.find((s) => s.value === draft.shape)?.hint}>
            <Select value={draft.shape} onValueChange={set("shape")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BOWL_SHAPES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {isRounds ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tables">
                <Input
                  type="number"
                  min={1}
                  max={200}
                  inputMode="numeric"
                  value={draft.tables}
                  onChange={num("tables")}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Seats per table">
                <Input
                  type="number"
                  min={2}
                  max={20}
                  inputMode="numeric"
                  value={draft.seatsPerTable}
                  onChange={num("seatsPerTable")}
                  className="tabular-nums"
                />
              </Field>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Tiers">
                  <Input
                    type="number"
                    min={1}
                    max={5}
                    inputMode="numeric"
                    value={draft.tiers}
                    onChange={num("tiers")}
                    className="tabular-nums"
                  />
                </Field>
                <Field label="Per side">
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    inputMode="numeric"
                    value={draft.perSide}
                    onChange={num("perSide")}
                    className="tabular-nums"
                  />
                </Field>
                <Field label="Tier depth %">
                  <Input
                    type="number"
                    min={3}
                    max={30}
                    inputMode="numeric"
                    value={draft.tierDepth}
                    onChange={num("tierDepth")}
                    className="tabular-nums"
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Rows per section">
                  <Input
                    type="number"
                    min={1}
                    max={80}
                    inputMode="numeric"
                    value={draft.rows}
                    onChange={num("rows")}
                    className="tabular-nums"
                  />
                </Field>
                <Field label="Seats per row">
                  <Input
                    type="number"
                    min={1}
                    max={80}
                    inputMode="numeric"
                    value={draft.seatsPerRow}
                    onChange={num("seatsPerRow")}
                    className="tabular-nums"
                  />
                </Field>
              </div>
            </>
          )}

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-surface-subtle p-3">
            <input
              type="checkbox"
              checked={reposition}
              onChange={(e) => setRepositionChoice(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary"
            />
            <span className="text-xs">
              <span className="block font-medium text-foreground">
                Place the {suggested.label.toLowerCase()} for this shape
              </span>
              <span className="mt-0.5 block text-text-tertiary">
                {currentFits
                  ? "Off keeps the central feature exactly where you put it."
                  : "The feature where it stands now leaves no room for a ring."}
              </span>
            </span>
          </label>

          <div className="rounded-lg border border-border bg-surface-subtle p-3 text-xs text-text-secondary">
            <p className="tabular-nums">
              {preview.length} sections · {bowlSeatCount(preview).toLocaleString("en-US")} seats
              {trimmed ? ` · ${plan.tiers} of ${plan.requestedTiers} tiers` : null}
            </p>
            {!plan.fits ? (
              <p className="mt-1 text-amber-600 dark:text-amber-400">
                The central feature leaves no room for a ring. Tick the box above, or make it
                smaller on the Floor panel.
              </p>
            ) : trimmed ? (
              <p className="mt-1 text-text-tertiary">
                Only {plan.tiers} tier{plan.tiers > 1 ? "s" : ""} fit around the feature at this
                depth — reduce the tier depth to get the rest.
              </p>
            ) : null}
            {hasSections ? (
              <p className="mt-1 text-red-600 dark:text-red-400">
                This replaces every section already on this map.
              </p>
            ) : null}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || preview.length === 0}
            onClick={submit}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LayoutGrid className="h-4 w-4" />}
            Generate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Compares layouts by content, since the database hands the keys back in its own order.
const layoutKey = (layout) => JSON.stringify(Object.entries(layout || {}).sort(([a], [b]) => (a < b ? -1 : 1)));

// Layout fields are buffered locally and committed on blur, so typing "12" into
// a seats-per-row box doesn't save the section once per keystroke.
function SectionPanel({
  section,
  seatCount,
  customLabels,
  deleting,
  onPatch,
  onKind,
  onRotate,
  onCommitLayout,
  onCommitRotation,
  onDelete,
}) {
  const saved = section.layout || {};
  const [draft, setDraft] = useState(saved);
  // Starts over for another section, or when the saved layout comes back different from the draft.
  const seed = `${section.id}${layoutKey(saved)}`;
  const [seededFrom, setSeededFrom] = useState(seed);
  if (seed !== seededFrom) {
    setSeededFrom(seed);
    setDraft(saved);
  }

  const setLayout = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));
  const commit = () => {
    // An emptied box falls back to the saved count instead of clearing the section.
    const next = { ...draft };
    for (const key of ["rows", "seatsPerRow"]) if (!next[key]) next[key] = saved[key] || 0;
    setDraft(next);
    if (layoutKey(next) !== layoutKey(saved)) onCommitLayout(next);
  };

  const isGa = section.kind === "ga";

  return (
    <SectionCard
      title={section.name || "Section"}
      action={
        <Button
          size="sm"
          variant="ghost"
          className="text-red-600 dark:text-red-400 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
          onClick={onDelete}
          disabled={deleting}
          aria-label="Delete section"
        >
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input
            value={section.name}
            onChange={(e) => onPatch({ name: e.target.value })}
            placeholder="e.g. Orchestra"
          />
        </Field>

        <Field label="Type" hint="A GA zone sells by capacity and has no chairs.">
          <Select value={section.kind} onValueChange={onKind}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="seated">Seated (individual chairs)</SelectItem>
              <SelectItem value="ga">General admission zone</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field
          label="Facing"
          hint="Degrees clockwise. 0 faces up; a bowl section is turned to face the field."
        >
          <Input
            type="number"
            min={0}
            max={359}
            inputMode="numeric"
            value={Math.round(section.rotation ?? 0)}
            onChange={(e) => onRotate(Number(e.target.value) || 0)}
            onBlur={onCommitRotation}
            className="tabular-nums"
          />
        </Field>

        {isGa ? null : (
          <Field label="Height" hint="How high it stands in the view from a seat. Automatic goes by its name and what's in front of it.">
            <Select
              value={String(saved.level ?? "auto")}
              onValueChange={(value) => onPatch({ layout: { ...saved, level: value === "auto" ? null : Number(value) } })}
            >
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
            <Input
              type="number"
              min={0}
              inputMode="numeric"
              value={section.capacity}
              onChange={(e) => onPatch({ capacity: Number(e.target.value) || 0 })}
              className="tabular-nums"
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
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={draft.rows ?? 0}
                  onChange={(e) => setLayout("rows")(Number(e.target.value) || 0)}
                  onBlur={commit}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Seats per row">
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={draft.seatsPerRow ?? 0}
                  onChange={(e) => setLayout("seatsPerRow")(Number(e.target.value) || 0)}
                  onBlur={commit}
                  className="tabular-nums"
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Row labels">
                <Select
                  value={draft.rowLabels || "alpha"}
                  disabled={customLabels}
                  onValueChange={(v) => {
                    const next = { ...draft, rowLabels: v };
                    setDraft(next);
                    onCommitLayout(next);
                  }}
                >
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
                <Input
                  value={draft.rowLabelStart ?? "A"}
                  disabled={customLabels}
                  onChange={(e) => setLayout("rowLabelStart")(e.target.value)}
                  onBlur={commit}
                />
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
              <Select
                value={draft.numbering || "continental"}
                disabled={customLabels}
                onValueChange={(v) => {
                  const next = { ...draft, numbering: v };
                  setDraft(next);
                  onCommitLayout(next);
                }}
              >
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
                <Input
                  type="number"
                  min={0}
                  max={90}
                  inputMode="numeric"
                  value={draft.curve ?? 0}
                  onChange={(e) => setLayout("curve")(Number(e.target.value) || 0)}
                  onBlur={commit}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Rake" hint="Row spacing toward the back">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  inputMode="numeric"
                  value={draft.rake ?? 0}
                  onChange={(e) => setLayout("rake")(Number(e.target.value) || 0)}
                  onBlur={commit}
                  className="tabular-nums"
                />
              </Field>
            </div>

            <Field label="Aisles after seat" hint="Comma-separated, e.g. 4, 8">
              <Input
                value={(draft.aisleAfter || []).join(", ")}
                onChange={(e) => setLayout("aisleAfter")(parseAisles(e.target.value))}
                onBlur={commit}
                placeholder="none"
              />
            </Field>
          </>
        )}

        <p className="border-t border-border pt-3 text-xs text-text-secondary tabular-nums">
          {isGa ? `${section.capacity} capacity` : `${seatCount} seats`}
        </p>
      </div>
    </SectionCard>
  );
}

// Pixels the pointer may move before a press counts as a drag.
const DRAG_SLOP = 4;

export function SeatMapEditor({ mapId, onBack }) {
  const [map, setMap] = useState(null);
  const [sections, setSections] = useState([]);
  const [seats, setSeats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [bowlOpen, setBowlOpen] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { confirm, dialog: confirmDialog } = useConfirm();
  // Panning is suppressed while a block is being dragged, so the floor doesn't
  // slide out from under it.
  const [dragging, setDragging] = useState(false);
  const canvasRef = useRef(null);
  const dragRef = useRef(null);

  // Bumping the token re-runs the fetch effect. Handlers reconcile through it
  // instead of calling a loader directly, keeping setState out of the effect body.
  const [reloadToken, setReloadToken] = useState(0);
  const reload = () => setReloadToken((t) => t + 1);

  useEffect(() => {
    let alive = true;
    getSeatMap(mapId).then((data) => {
      if (!alive) return;
      if (data) {
        setMap(data);
        setSections(data.sections);
        setSeats(data.seats);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [mapId, reloadToken]);

  // Every seat position depends on the canvas shape, so the aspect travels with
  // each generator call rather than being assumed.
  const aspect = map?.aspect || "16/10";
  // Mirrored into a ref for the window-level drag listener, which is bound once
  // and would otherwise close over the aspect from the first render.
  const aspectRef = useRef(aspect);
  useEffect(() => {
    aspectRef.current = aspect;
  }, [aspect]);

  const selected = useMemo(
    () => sections.find((s) => s.id === selectedId) || null,
    [sections, selectedId],
  );

  const selectedSeats = useMemo(
    () => (selected ? seats.filter((s) => s.sectionId === selected.id) : EMPTY_SEATS),
    [seats, selected],
  );

  const customLabels = useMemo(
    () => Boolean(selected) && hasCustomLabels(selectedSeats, selected, aspect),
    [selectedSeats, selected, aspect],
  );

  // The window the canvas is currently drawing, published by the chart. The
  // draggable section boxes are positioned against it so the two layers can
  // never disagree about where a block is.
  const [chartWindow, setChartWindow] = useState(null);
  const ar = useMemo(() => aspectRatio(map?.aspect), [map?.aspect]);
  const seatPitch = useMemo(
    () => measureSeatPitch(selectedSeats, map?.aspect),
    [selectedSeats, map?.aspect],
  );
  // The editor colours by availability nowhere — a section is just a block with
  // a name and a count until someone prices it on an event.
  const sectionMetaFor = useMemo(
    () => (section) => ({
      available: section.kind === "ga" ? section.capacity : sectionSeatCount(section),
      price: null,
    }),
    [],
  );

  const stats = useMemo(() => {
    const seated = sections.filter((s) => s.kind !== "ga");
    const ga = sections.filter((s) => s.kind === "ga");
    const accessible = seats.filter(
      (s) => s.kind === "wheelchair" || s.kind === "companion",
    );
    return [
      { label: "Seats", value: String(seats.length), footer: `${seated.length} sections` },
      {
        label: "GA capacity",
        value: String(ga.reduce((sum, s) => sum + (Number(s.capacity) || 0), 0)),
        footer: `${ga.length} zones`,
      },
      { label: "Accessible", value: String(accessible.length), footer: "Wheelchair + companion" },
      {
        label: "Total capacity",
        value: String(
          seats.length + ga.reduce((sum, s) => sum + (Number(s.capacity) || 0), 0),
        ),
        footer: "Seated + standing",
      },
    ];
  }, [sections, seats]);

  // --- floor config --------------------------------------------------------

  // The floor's shape, central feature and traced plan all live in the map's
  // config jsonb, so one patch + one save serves all of them.
  const patchConfig = (partial) => {
    const config = { ...(map?.config || {}), ...partial };
    setMap((prev) => (prev ? { ...prev, config, ...partial } : prev));
    updateSeatMap(mapId, { config }).then((row) => {
      if (!row) toast.error("Couldn't save the floor.");
    });
  };

  const uploadPlan = (file) => uploadVenueImage(map?.venueId, file);

  // --- places --------------------------------------------------------------

  const places = useMemo(() => normalizePlaces(map?.config?.places), [map?.config?.places]);
  const [placeId, setPlaceId] = useState(null);
  const chosenPlace = places.find((place) => place.id === placeId) || null;

  const pickPlace = (id) => {
    select(null);
    setPlaceId(id);
  };
  const addPlace = (kind) => {
    // It lands in the middle of what's on screen, a little along from one that's already there.
    let [x, y] = chartWindow ? [(chartWindow.xMin + chartWindow.xMax) / 2 / ar, (chartWindow.yMin + chartWindow.yMax) / 2] : [50, 50];
    while (places.some((place) => Math.hypot(place.x - x, place.y - y) < 2) && x < 96 && y < 96) [x, y] = [x + 2.5, y + 2.5];
    const place = normalizePlace({ id: crypto.randomUUID(), kind, x, y });
    patchConfig({ places: [...places, place] });
    pickPlace(place.id);
  };
  const editPlace = (id, patch) => patchConfig({ places: normalizePlaces(places.map((place) => (place.id === id ? { ...place, ...patch } : place))) });
  const deletePlace = (id) => {
    patchConfig({ places: places.filter((place) => place.id !== id) });
    setPlaceId(null);
  };

  // --- section mutations ---------------------------------------------------

  const patchSection = (id, partial) => {
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...partial } : s)));
    updateSection(id, partial).then((row) => {
      if (!row) toast.error("Couldn't save the section.");
    });
  };

  // Saves run one at a time, so a later edit never overtakes an earlier one.
  const savesRef = useRef({ last: Promise.resolve(), waiting: 0, failed: false });

  // Saves an edit that moves chairs. The section already shows it; the chairs follow once it lands, and a refused edit is undone.
  const saveSection = useCallback((id, patch) => {
    const saves = savesRef.current;
    saves.waiting += 1;
    saves.last = saves.last.then(async () => {
      const result = await saveSectionSeats(id, patch, aspectRef.current);
      saves.waiting -= 1;
      if (result === "locked") {
        toast.error(`That would remove seats that are sold or held, so nothing was changed. ${FREE_SEATS}`);
      } else if (!result) {
        toast.error("Couldn't save the section.");
      } else {
        setSeats((prev) => [...prev.filter((s) => s.sectionId !== id), ...result.seats]);
        if (!saves.waiting) {
          const { layout } = result.section;
          setSections((prev) => prev.map((s) => (s.id === id ? { ...s, layout } : s)));
        }
      }
      saves.failed ||= !result || result === "locked";
      if (saves.failed && !saves.waiting) {
        saves.failed = false;
        setReloadToken((t) => t + 1);
      }
    });
  }, []);

  const editSection = (id, patch) => {
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    saveSection(id, patch);
  };

  // Fields save on blur, so leave the open one before the panel switches to another section.
  const select = (id) => {
    document.activeElement?.blur?.();
    setSelectedId(id);
    setPlaceId(null);
  };

  const addSection = async () => {
    const created = await createSection({
      id: crypto.randomUUID(),
      seatMapId: mapId,
      name: `Section ${sections.length + 1}`,
      kind: "seated",
      x: 10,
      y: 10,
      width: 40,
      height: 25,
      layout: DEFAULT_LAYOUT,
      sortOrder: sections.length,
    });
    if (!created) {
      toast.error("Couldn't add the section.");
      return;
    }
    const result = await saveSectionSeats(created.id, {}, aspect);
    if (!result?.seats) toast.error("Section added, but its seats didn't generate.");
    setSections((prev) => [...prev, created]);
    setSeats((prev) => [...prev, ...(result?.seats ?? [])]);
    setSelectedId(created.id);
  };

  const removeSection = async (section) => {
    const count = seats.filter((s) => s.sectionId === section.id).length;
    const sure = await confirm({
      title: `Delete ${section.name || "this section"}?`,
      description: `${
        count ? `This also deletes its ${count.toLocaleString("en-US")} seat${count === 1 ? "" : "s"}. ` : ""
      }It disappears from every event that uses this map, and you can't undo it.`,
      action: "Delete section",
      destructive: true,
    });
    if (!sure) return;
    setDeleting(true);
    await savesRef.current.last;
    const result = await deleteSection(section.id);
    setDeleting(false);
    if (result === "locked") {
      toast.error(`This section has seats that are sold or held, so it can't be deleted. ${FREE_SEATS}`);
      return;
    }
    if (!result) {
      toast.error("Couldn't delete the section.");
      reload();
      return;
    }
    setSections((prev) => prev.filter((s) => s.id !== section.id));
    setSeats((prev) => prev.filter((s) => s.sectionId !== section.id));
    setSelectedId((current) => (current === section.id ? null : current));
    toast.success("Section deleted.");
  };

  const cycleSeatKind = (seat) => {
    const next = SEAT_KIND_CYCLE[(SEAT_KIND_CYCLE.indexOf(seat.kind) + 1) % SEAT_KIND_CYCLE.length];
    setSeats((prev) => prev.map((s) => (s.id === seat.id ? { ...s, kind: next } : s)));
    updateSeat(seat.id, { kind: next }).then((row) => {
      if (!row) toast.error("Couldn't update the seat.");
    });
  };

  // The block turns as you type; it saves with its chairs when you leave the field.
  const turnedRef = useRef(false);
  const rotateSection = (rotation) => {
    turnedRef.current = true;
    setSections((prev) => prev.map((s) => (s.id === selectedId ? { ...s, rotation } : s)));
  };
  const commitRotation = () => {
    if (!turnedRef.current || !selected) return;
    turnedRef.current = false;
    saveSection(selected.id, { rotation: selected.rotation });
  };

  // Repairs a map whose chairs drifted from their blocks: the blocks stay, and the chairs are laid out on them again.
  const runRebuild = async () => {
    setRebuilding(true);
    await savesRef.current.last;
    const result = await rebuildMapSeats(mapId, aspect);
    setRebuilding(false);
    if (!result) {
      toast.error("Couldn't rebuild the seats.");
      return;
    }
    reload();
    if (result.partial) {
      toast.error(`Only ${result.sections} sections were rebuilt. Rebuild again to finish the rest.`);
      return;
    }
    toast.success(
      `Rebuilt ${result.seats.toLocaleString("en-US")} seats across ${result.sections} sections.`,
    );
  };

  // `nextField` is set when the dialog repositioned the central feature to suit
  // the chosen shape — the ring is built around it, so it has to be saved with
  // the sections or the map would draw a bowl around a feature somewhere else.
  const runBowl = async (drafts, nextField) => {
    const result = await createBowl(mapId, drafts, {
      replace: sections.length > 0,
      aspect,
    });
    if (result === "locked") {
      toast.error(`A new bowl replaces every seat on this map, and some are sold or held. ${FREE_SEATS}`);
      return false;
    }
    if (!result) {
      toast.error("Couldn't generate the bowl.");
      return false;
    }
    if (nextField) patchConfig({ field: nextField });
    reload();
    setSelectedId(null);
    if (result.partial) {
      toast.error(`Generated ${result.sections} sections, but only ${result.seats} seats landed.`);
      return true;
    }
    toast.success(
      `Generated ${result.sections} sections and ${result.seats.toLocaleString("en-US")} seats.`,
    );
    return true;
  };

  const runImport = async (parsed) => {
    const result = await importManifest(mapId, parsed, aspect);
    if (!result) {
      toast.error("Couldn't import the manifest.");
      return false;
    }
    reload();
    toast.success(`Imported ${result.seats} seats across ${result.sections} sections.`);
    return true;
  };

  // --- canvas drag ---------------------------------------------------------

  // The section's box lies over its chairs, so a click on the selected section is passed on to the chair beneath it.
  const chairClickRef = useRef(false);
  const onSectionBoxClick = (event) => {
    if (!chairClickRef.current) return;
    chairClickRef.current = false;
    const seat = canvasRef.current?.seatAt(event.clientX, event.clientY);
    if (seat) cycleSeatKind(seat);
  };

  const onPointerDown = (event, section, mode) => {
    event.preventDefault();
    event.stopPropagation();
    if (!canvasRef.current) return;
    dragRef.current = {
      id: section.id,
      mode,
      wasSelected: section.id === selectedId,
      startX: event.clientX,
      startY: event.clientY,
      origin: { x: section.x, y: section.y, width: section.width, height: section.height },
    };
    setDragging(true);
    select(section.id);
  };

  useEffect(() => {
    const onMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      // A hand that slips a pixel or two is still clicking.
      if (!drag.next && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_SLOP) return;
      // Deltas go through the canvas so a block tracks the cursor at any zoom.
      const { x: dx, y: dy } = canvasRef.current.toPercentDelta(
        event.clientX - drag.startX,
        event.clientY - drag.startY,
      );
      const next =
        drag.mode === "resize"
          ? {
              x: drag.origin.x,
              y: drag.origin.y,
              width: clampSize(drag.origin.width + dx),
              height: clampSize(drag.origin.height + dy),
            }
          : {
              x: clampPos(drag.origin.x + dx),
              y: clampPos(drag.origin.y + dy),
              width: drag.origin.width,
              height: drag.origin.height,
            };
      drag.next = next;
      setSections((prev) => prev.map((s) => (s.id === drag.id ? { ...s, ...next } : s)));
    };

    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      chairClickRef.current = Boolean(drag && !drag.next && drag.mode === "move" && drag.wasSelected);
      setDragging(false);
      // No movement between down and up is a plain click, not a drag.
      if (!drag?.next) return;
      saveSection(drag.id, drag.next);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [saveSection]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-text-secondary">
        <LogoLoading size={40} />
      </div>
    );
  }

  if (!map) {
    return (
      <EmptyState
        icon={ArmchairIcon}
        title="Configuration not found"
        description="It may have been deleted."
        action={
          <Button variant="ghost" onClick={onBack}>
            Back to configurations
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All configurations
        </button>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => setBowlOpen(true)}
          >
            <LayoutGrid className="h-4 w-4" /> Generate bowl
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="h-4 w-4" /> Import CSV
          </Button>
          {sections.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={rebuilding}
              onClick={runRebuild}
              title="Re-lay every section's chairs from its current position and layout."
              className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            >
              {rebuilding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Rebuild seats
            </Button>
          ) : null}
          <AddPlaceMenu onAdd={addPlace} full={places.length >= MAX_PLACES} />
          <Button
            size="sm"
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={addSection}
          >
            <Plus className="h-4 w-4" /> Add section
          </Button>
        </div>
      </div>

      <StatsBar stats={stats} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        {/* Floor. ECharts draws the venue — the field, every section, and the
            selected block's chairs — because that is the part whose cost grows
            with the venue. The section boxes on top stay real DOM: there are
            only ever a few dozen of them, and dragging, resizing, focus rings
            and keyboard nudge are free there and hand-written on a canvas.
            Both layers read the SAME window, so they cannot drift apart. */}
        <div
          className="relative overflow-hidden rounded-xl border border-border bg-surface-subtle"
          style={{ aspectRatio: map.aspect }}
          // The zoom buttons sit on the canvas too, and using them keeps the section selected.
          onPointerDown={(e) => {
            if (!e.target.closest("button")) select(null);
          }}
        >
          <VenueChart
            ref={canvasRef}
            className="absolute inset-0"
            aspect={map.aspect}
            sections={sections}
            seats={selected ? selectedSeats : EMPTY_SEATS}
            field={map.field}
            seatPitch={seatPitch}
            panDisabled={dragging}
            onViewChange={setChartWindow}
            seatState={(seat) => seat.kind || "standard"}
            seatColors={SEAT_KIND_HEX}
            // Every chair is clickable here — a click changes its KIND rather
            // than buying it.
            seatInteractive={() => true}
            onSeatClick={cycleSeatKind}
            seatLabel={(seat) => `Row ${seat.rowLabel} seat ${seat.seatLabel}, ${seat.kind}`}
            sectionMeta={sectionMetaFor}
          />

          {sections.length === 0 ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="text-sm text-text-secondary">
                Generate a bowl, add a section, or import a CSV manifest.
              </p>
            </div>
          ) : null}

          {/* The editable layer. Positioned against the chart's own window, so
              it pans and zooms with the venue underneath it. */}
          <div className="pointer-events-none absolute inset-0">
            {chartWindow
              ? sections.map((section) => {
                  const isSelected = section.id === selectedId;
                  const count =
                    section.kind === "ga" ? section.capacity : sectionSeatCount(section);
                  const box = boxInWindow(section, chartWindow, ar);
                  if (!box) return null;
                  // The chart draws a traced section's shape and name; its box here is only as much of it as you can press.
                  const traced = isTraced(section);
                  return (
                    <div
                      key={section.id}
                      role="button"
                      tabIndex={0}
                      onPointerDown={(e) => onPointerDown(e, section, "move")}
                      onClick={onSectionBoxClick}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") setSelectedId(section.id);
                      }}
                      aria-label={`${section.name}, ${count} seats`}
                      className={cn(
                        "pointer-events-auto absolute cursor-move rounded-lg border transition-colors",
                        traced
                          ? "border-transparent"
                          : section.kind === "ga"
                            ? "border-amber-400/30 bg-amber-400/10"
                            : "border-sky-400/30 bg-sky-400/10",
                        isSelected && "ring-2 ring-primary",
                      )}
                      style={{
                        left: `${box.left}%`,
                        top: `${box.top}%`,
                        width: `${box.width}%`,
                        height: `${box.height}%`,
                        transform: section.rotation
                          ? `rotate(${section.rotation}deg)`
                          : undefined,
                        clipPath:
                          traced && !isSelected
                            ? `polygon(${section.layout.plan.shape.map((p) => p.map((n) => `${(n * 100).toFixed(2)}%`).join(" ")).join(",")})`
                            : undefined,
                      }}
                    >
                      {traced ? null : (
                        <>
                          <span className="pointer-events-none absolute left-2 top-1.5 text-[11px] font-medium uppercase tracking-wide text-foreground">
                            {section.name}
                          </span>
                          <span className="pointer-events-none absolute right-2 top-1.5 text-[11px] tabular-nums text-text-secondary">
                            {count}
                          </span>
                        </>
                      )}

                      {isSelected ? (
                        <span
                          role="presentation"
                          onPointerDown={(e) => onPointerDown(e, section, "resize")}
                          className="absolute -bottom-1 -right-1 h-3 w-3 cursor-se-resize rounded-sm border border-primary bg-background"
                        />
                      ) : null}
                    </div>
                  );
                })
              : null}
            {chartWindow ? (
              <EditablePlaces
                places={places}
                view={chartWindow}
                ar={ar}
                selectedId={placeId}
                onSelect={pickPlace}
                onChange={editPlace}
                onDelete={deletePlace}
                toDelta={(dx, dy) => canvasRef.current.toPercentDelta(dx, dy)}
              />
            ) : null}
          </div>
        </div>

        {/* Panel */}
        <div className="space-y-4">
          {selected ? (
            <SectionPanel
              section={selected}
              seatCount={selectedSeats.length}
              customLabels={customLabels}
              deleting={deleting}
              onPatch={(partial) => patchSection(selected.id, partial)}
              onKind={(kind) => editSection(selected.id, { kind })}
              onRotate={rotateSection}
              onCommitLayout={(layout) => editSection(selected.id, { layout })}
              onCommitRotation={commitRotation}
              onDelete={() => removeSection(selected)}
            />
          ) : chosenPlace ? (
            <PlacePanel
              key={chosenPlace.id}
              place={chosenPlace}
              onChange={(patch) => editPlace(chosenPlace.id, patch)}
              onDelete={() => deletePlace(chosenPlace.id)}
            />
          ) : (
            <>
              <MapFloorPanel
                config={map.config}
                field={map.field}
                background={map.background}
                onChange={patchConfig}
                onUpload={uploadPlan}
                description="Pick a section on the floor to edit its rows and seats, or set the room up here."
              />
              <PlacesCard places={places} onSelect={pickPlace} />
            </>
          )}

          {selected && selected.kind !== "ga" ? (
            <SectionCard title="Seat legend">
              <ul className="space-y-2 text-xs text-text-secondary">
                {SEAT_KIND_CYCLE.map((kind) => (
                  <li key={kind} className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full border",
                        SEAT_KIND_STYLE[kind],
                      )}
                    />
                    <span className="capitalize">{kind}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 border-t border-border pt-3 text-xs text-text-tertiary">
                Click a chair on the floor to cycle its type.
              </p>
            </SectionCard>
          ) : null}
        </div>
      </div>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onImport={runImport} />
      <BowlDialog
        open={bowlOpen}
        onOpenChange={setBowlOpen}
        field={map.field}
        aspect={aspect}
        hasSections={sections.length > 0}
        onGenerate={runBowl}
      />
      {confirmDialog}
    </div>
  );
}

// Preview helper for the create dialog — shows what a layout will produce before
// anything is written.
export function previewSeatCount(layout) {
  return generateSeats({ x: 0, y: 0, width: 100, height: 100, layout }).length;
}

export default SeatMapEditor;
