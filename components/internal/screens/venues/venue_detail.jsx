"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Loader2, MapPin } from "lucide-react";

import { EditorShell } from "@/components/internal/shared/editor_shell";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";

import { VENUE_STATUS_MAP, venueLocation } from "./constants";
import { VENUE_NAV, SECTIONS } from "./venue_sections";

// Guidelines save on their own, so they never count as unsaved edits here.
const formKey = (venue) => JSON.stringify({ ...venue, guidelines: undefined });

export function VenueDetailScreen({ venue, onBack, onUpdate }) {
  // Editable working copy. Sections patch this; the header reflects edits live,
  // and Save lifts it back to the list (which persists).
  const [form, setForm] = useState(venue);
  const [saving, setSaving] = useState(false);
  const [savedKey, setSavedKey] = useState(() => formKey(venue));
  const { leave, dialog } = useUnsavedGuard(formKey(form) !== savedKey);
  // Re-seed when a different venue is opened (render-phase reset).
  const [seedId, setSeedId] = useState(venue?.id);
  if (venue && venue.id !== seedId) {
    setSeedId(venue.id);
    setForm(venue);
    setSavedKey(formKey(venue));
  }

  if (!venue) return null;

  const patch = (partial) => setForm((f) => ({ ...f, ...partial }));

  // Commit = patch + persist immediately. Used by the media section so uploads
  // stick without a separate Save.
  const commit = async (partial) => {
    const next = { ...form, ...partial };
    setForm(next);
    const ok = await onUpdate?.(next);
    if (ok) setSavedKey(formKey(next));
    return ok;
  };

  const save = async () => {
    setSaving(true);
    // A failed save has already been reported by onUpdate.
    if (await onUpdate?.(form)) {
      setSavedKey(formKey(form));
      toast.success("Changes saved.");
    }
    setSaving(false);
  };

  const location = venueLocation(form);

  return (
    <>
      <EditorShell
        back={{ label: "All venues", onClick: () => leave(onBack) }}
        title={form.name || "Untitled venue"}
        status={form.status}
        statusMap={VENUE_STATUS_MAP}
        meta={
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-text-secondary" />
            {[form.type, location].filter(Boolean).join(" · ") || "No location yet"}
          </span>
        }
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving}
            onClick={save}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save Changes
          </Button>
        }
        nav={VENUE_NAV}
        sections={SECTIONS}
        sectionProps={{ venue: form, patch, commit }}
        defaultSection="details"
      />
      {dialog}
    </>
  );
}

export default VenueDetailScreen;
