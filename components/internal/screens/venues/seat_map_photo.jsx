"use client";

import React, { useRef, useState } from "react";
import { ImageIcon, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui";
import { Field } from "@/components/internal/shared/screen_kit";
import { removeEventImage, uploadVenueImage } from "@/lib/supabase/storage";

// One photo of what you see from a section. The file it replaces is deleted once the new one is saved, never before.
export function SectionPhoto({ section, venueId, edits }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(null);

  const save = async (photo) => {
    const saved = await edits.setPhoto(section.id, photo);
    if (saved?.oldPath) removeEventImage(saved.oldPath);
    return Boolean(saved);
  };

  const upload = async (file) => {
    if (!file) return;
    setBusy("upload");
    const added = await uploadVenueImage(venueId, file);
    if (!added?.url) toast.error("Couldn't upload the photo.");
    else if (await save({ viewUrl: added.url, viewPath: added.path })) toast.success("Photo saved.");
    // The save can have landed even when its answer got lost, so look before deleting the file.
    else if (!edits.get().saved?.sections.some((s) => s.viewPath === added.path)) removeEventImage(added.path);
    setBusy(null);
  };

  const remove = async () => {
    setBusy("remove");
    if (await save({ viewUrl: "", viewPath: "" })) toast.success("Photo removed.");
    setBusy(null);
  };

  return (
    <div className="space-y-3 border-t border-border pt-4">
      {section.viewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={section.viewUrl}
          alt={`The view from ${section.name || "this section"}`}
          className="aspect-video w-full rounded-lg border border-border bg-surface-card object-cover"
        />
      ) : null}
      <Field label="View from here" hint="A photo taken from this section. Buyers can open it when they choose seats.">
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            aria-label="Photo of the view"
            className="hidden"
            onChange={(e) => {
              upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={Boolean(busy)}
            onClick={() => fileRef.current?.click()}
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
          >
            {busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
            {section.viewUrl ? "Replace photo" : "Upload photo"}
          </Button>
          {section.viewUrl ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={Boolean(busy)}
              aria-label="Remove the photo"
              onClick={remove}
              className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
            >
              {busy === "remove" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            </Button>
          ) : null}
        </div>
      </Field>
    </div>
  );
}
