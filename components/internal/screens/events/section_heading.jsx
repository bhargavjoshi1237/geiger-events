"use client";

import React, { useRef, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";

import { InlineTitleInput, SectionCard, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { useEventConfig, useReportEdits } from "@/lib/events/use-event-config";
import {
  SECTION_TITLE_DEFAULTS,
  SECTION_TITLE_MAX,
  withSectionTitle,
} from "@/lib/events/section_titles";

// A settings row whose control drops under its text on a phone.
export const STACKED_ROW = "flex-col items-stretch gap-3 sm:flex-row sm:items-center";

// Auto-sized heading input: Enter or blur hands back the draft, Escape hands back null.
export function HeadingInput({ initial, fallback, onDone, className }) {
  const [draft, setDraft] = useState(initial);
  const cancelled = useRef(false);

  return (
    <InlineTitleInput
      autoFocus
      value={draft}
      maxLength={SECTION_TITLE_MAX}
      placeholder={fallback}
      aria-label="Section heading"
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => onDone(cancelled.current ? null : draft)}
      className={className}
    />
  );
}

// Settings row that names a section's heading on the event page, with its own Save and Reset.
export function PageHeadingRow({ event, section, onPatch }) {
  const [titles, setTitles, saveTitles, saving] = useEventConfig(
    event,
    "sectionTitles",
    {},
    onPatch,
  );
  const fallback = SECTION_TITLE_DEFAULTS[section];
  const custom = String(titles?.[section] || "").trim();
  const shown = custom || fallback;
  const [draft, setDraft] = useState(null);
  const dirty = draft !== null && (draft.trim() || fallback) !== shown;
  useUnsavedGuard(dirty);
  useReportEdits(dirty);

  const save = async (next, successMsg) => {
    // A failed save keeps what was typed, so it can be tried again.
    if (await saveTitles(withSectionTitle(titles, section, next), { successMsg })) setDraft(null);
    else setTitles(titles);
  };

  return (
    <SettingRow
      className="flex-col items-stretch gap-3 lg:flex-row lg:items-center"
      title="Heading on your page"
      description={`What guests see above this section. The default is “${fallback}”.`}
      control={
        <form
          className="flex flex-wrap items-stretch gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && !saving) save(draft, "Section heading saved.");
          }}
        >
          <Input
            aria-label="Heading on your page"
            value={draft ?? shown}
            maxLength={SECTION_TITLE_MAX}
            placeholder={fallback}
            disabled={saving}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !dirty) return;
              e.preventDefault();
              setDraft(null);
            }}
            className="min-w-48 flex-1 lg:w-64 lg:flex-none"
          />
          <Button type="submit" disabled={!dirty || saving} className="h-auto">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
          {custom ? (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              title={`Go back to “${fallback}”`}
              onClick={() => save("", "Section heading reset.")}
              className="h-auto"
            >
              <RotateCcw className="h-4 w-4" /> Reset
            </Button>
          ) : null}
        </form>
      }
    />
  );
}

// The same row in a card of its own, for sections with no other page settings.
export function PageHeadingCard(props) {
  return (
    <SectionCard>
      <SettingsList>
        <PageHeadingRow {...props} />
      </SettingsList>
    </SectionCard>
  );
}
