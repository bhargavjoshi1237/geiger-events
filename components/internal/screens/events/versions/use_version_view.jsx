"use client";

import React, { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { eventWith } from "@/lib/events/versions/preview";
import { getVersion } from "@/lib/supabase/event_versions";
import { EventPublicPage } from "../event_public_page";
import { VersionDialog } from "./version_dialog";

// Opens one version in its dialog, or its page as a preview. Render `view` once.
export function useVersionView({ event, unsaved, aboutOf, onLive, onScheduled, onClosed }) {
  // { version, scheduling, preview, dialog }: `dialog` says there is one to come back to from the preview.
  const [open, setOpen] = useState(null);
  const show = (version, { scheduling = false } = {}) => setOpen({ version, scheduling, dialog: true });
  const close = () => {
    setOpen(null);
    onClosed?.();
  };

  const preview = async (version) => {
    const detail = await getVersion(version.id);
    if (detail?.next) setOpen({ version, preview: detail });
    else toast.error(detail?.missing ? "This version was deleted." : "Couldn't open the preview. Try again.");
  };
  // Stays the same function: the preview adds a step to the browser's history every time it changes.
  const closePreview = useCallback(() => setOpen((now) => (now?.dialog ? { ...now, preview: null } : null)), []);

  const page = open?.preview ? eventWith(event, open.preview.live, open.preview.next) : null;
  const view = (
    <>
      <VersionDialog
        open={open?.dialog && !open.preview ? open : null}
        aboutOf={aboutOf}
        event={event}
        unsaved={unsaved}
        onScheduling={(scheduling) => setOpen((now) => ({ ...now, scheduling }))}
        onPreview={(detail) => setOpen((now) => ({ ...now, preview: detail }))}
        onLive={(saved) => { setOpen(null); onLive(saved); }}
        onScheduled={() => { setOpen(null); onScheduled(); }}
        onClose={close}
      />
      {page ? createPortal(<EventPublicPage event={page} design={page.pageDesign} onClose={closePreview} />, document.body) : null}
    </>
  );
  return { show, preview, view };
}
