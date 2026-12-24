"use client";

import React, { useMemo, useState } from "react";
import { LayoutGrid, Loader2, Upload } from "lucide-react";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@geiger/ui";
import { MapField } from "@/components/internal/shared/map_field";
import { Field } from "@/components/internal/shared/screen_kit";
import { BOWL_SHAPES, bowlSeatCount, planBowl, suggestField } from "@/lib/seating/bowl";
import { parseManifest } from "@/lib/seating/csv";

// The two ways to fill a whole seat map at once: a pasted seat list, or a bowl laid out around the centre feature.

export function ImportDialog({ open, onOpenChange, onImport }) {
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
    // Shown in the dialog rather than a toast, so a long list stays readable.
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

// A miniature of exactly what will be written, on a box with the map's own shape.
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

// Lays a whole bowl out in one go. It's only a preview until the organiser confirms.
export function BowlDialog({ open, onOpenChange, field, aspect, onGenerate, hasSections }) {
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

  // A ring needs its centre feature somewhere it can go around; a new map has its stage at the top edge, where none fits.
  const suggested = useMemo(() => suggestField(draft.shape, field), [draft.shape, field]);
  const currentFits = useMemo(
    () => planBowl({ ...draft, field, aspect }).fits,
    [draft, field, aspect],
  );
  const [repositionChoice, setRepositionChoice] = useState(null);
  // On when the feature can't host this shape where it stands, until the organiser decides.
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
                This replaces every section already on this map, and you can&apos;t undo it.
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
