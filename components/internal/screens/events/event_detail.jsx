"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Eye, ExternalLink, Loader2 } from "lucide-react";

import { EditorShell } from "@/components/internal/shared/editor_shell";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import { useAddons } from "@/context/addons-context";

import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { EVENT_STATUS_MAP, formatDate } from "./sample_data";
import { EventPublicPage } from "./event_public_page";
import { EventCardViewerButton } from "./event_card_viewer";
import { PageDesignSection, defaultPageDesign } from "./page_design";
import { NAV_GROUPS, SECTIONS } from "./event_sections";
import { updateEventMeta } from "@/lib/supabase/events";
import { EventSavedContext } from "@/lib/events/use-event-config";
import { EVENT_ACCESS_HINT, useEventAccess } from "@/lib/events/use-event-access";
import { useWorkspace } from "../workspace/state/use_workspace";
import { isWorkspaceSection, withWorkspaceNav } from "../workspace/nav";
import { WorkspaceShell } from "../workspace/shell/workspace_shell";

// What Save Changes writes. Sections that save themselves keep other keys on the form, and those never count as unsaved.
const SAVED_KEYS = ["name", "status", "type", "date", "time", "venue", "venueId", "address", "city", "timezone", "visibility", "organizer", "summary", "coverUrl", "gallery", "seriesId", "capacity", "isListable"];
const savedState = (form, design) => ({ form: JSON.stringify(SAVED_KEYS.map((key) => form?.[key] ?? "")), design: JSON.stringify(design) });

export function EventDetailScreen({ event, events, onBack, onUpdate, onSaved }) {
  const { section: active, setSection: setActive, openEventSection } = useWorkspaceUrl();
  const { isEnabled } = useAddons();
  const { canEdit } = useEventAccess(event?.id);
  const workspace = useWorkspace(event?.id);
  const nav = withWorkspaceNav(NAV_GROUPS, workspace);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [design, setDesign] = useState(
    () => event?.pageDesign || defaultPageDesign(),
  );
  const [form, setForm] = useState(event);
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState(() => savedState(form, design));
  const current = savedState(form, design);
  const { leave, dialog } = useUnsavedGuard(current.form !== baseline.form || current.design !== baseline.design);
  const [seedId, setSeedId] = useState(event?.id);
  if (event && event.id !== seedId) {
    setSeedId(event.id);
    setForm(event);
    setDesign(event?.pageDesign || defaultPageDesign());
    setBaseline(savedState(event, event?.pageDesign || defaultPageDesign()));
  }

  if (!event) return null;

  if (isWorkspaceSection(active)) {
    return (
      <WorkspaceShell event={form} events={events} section={active} onNavigate={setActive} onExit={() => setActive("overview")}
        onSwitchEvent={openEventSection ? (id) => openEventSection(id, "workspace") : undefined} />
    );
  }

  const patch = (partial) => setForm((f) => ({ ...f, ...partial }));
  const mirrorSaved = (partial) => {
    patch(partial);
    onSaved?.(form.id, partial);
  };

  const commit = async (partial) => {
    const next = { ...form, ...partial };
    setForm(next);
    const ok = await onUpdate?.(next);
    if (ok) setBaseline((prev) => ({ ...prev, form: savedState(next).form }));
    return ok;
  };

  const save = async () => {
    setSaving(true);
    const [eventSaved, designSaved] = await Promise.all([
      onUpdate?.({ ...form, pageDesign: design }),
      updateEventMeta(form.id, { pageDesign: design }),
    ]);
    setSaving(false);
    // A failed event save has already been reported by onUpdate.
    if (!designSaved) toast.error("Couldn't save the page design. Try again.");
    else if (eventSaved) {
      setBaseline(current);
      toast.success("Changes saved.");
    }
  };

  const persistDesign = async (next) => {
    setDesign(next);
    onUpdate?.({ ...form, pageDesign: next });
    const ok = Boolean(await updateEventMeta(form.id, { pageDesign: next }));
    if (ok) setBaseline((prev) => ({ ...prev, design: JSON.stringify(next) }));
    return ok;
  };

  const viewLive = () => {
    if (typeof window !== "undefined") {
      window.open(
        `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${form.id}`,
        "_blank",
        "noopener,noreferrer",
      );
    }
  };

  return (
    <EventSavedContext.Provider value={mirrorSaved}>
    <EditorShell
      searchable
      back={{ label: "All Events", onClick: () => leave(onBack) }}
      title={form.name}
      status={form.status}
      statusMap={EVENT_STATUS_MAP}
      meta={
        [formatDate(form.date), form.time, form.venue]
          .filter(Boolean)
          .join(" · ") || "No date or venue set yet"
      }
      actions={
        <>
          <EventCardViewerButton key={form.id} event={form} />
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={viewLive}
            title="View live page"
            aria-label="View live page"
          >
            <ExternalLink className="h-4 w-4" />
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving || !canEdit}
            title={canEdit ? undefined : EVENT_ACCESS_HINT.edit}
            onClick={save}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save Changes
          </Button>
        </>
      }
      nav={nav}
      subject={form}
      navContext={{ isEnabled }}
      active={active}
      onActiveChange={setActive}
      sectionAction={
        active === "design" ? (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-4 w-4" /> Preview
          </Button>
        ) : null
      }
      after={
        previewOpen ? (
          <EventPublicPage
            event={form}
            design={design}
            onClose={() => setPreviewOpen(false)}
          />
        ) : null
      }
    >
      {({ activeItem }) => {
        const locked = canEdit ? null : <p className="mb-5 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">{EVENT_ACCESS_HINT.edit}</p>;
        if (active === "design") {
          return (
            <>
            {locked}
            <PageDesignSection
              design={design}
              event={form}
              onChange={setDesign}
              onPersist={persistDesign}
              onPreview={() => setPreviewOpen(true)}
              eventId={form?.id}
              onPatch={patch}
            />
            </>
          );
        }
        const ActiveSection = SECTIONS[active] || SECTIONS.overview;
        return (
          <>
          {locked}
          <ActiveSection
            event={form}
            headerItem={activeItem}
            onPatch={patch}
            onCommit={commit}
            onNavigate={setActive}
            onPreview={() => setPreviewOpen(true)}
            onViewLive={viewLive}
          />
          </>
        );
      }}
    </EditorShell>
    {dialog}
    </EventSavedContext.Provider>
  );
}

export default EventDetailScreen;
