"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Eye, ExternalLink } from "lucide-react";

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
import { BuilderScreen } from "./ai_builder/builder_screen";
import { useAiReady } from "./ai_builder/use_ai_status";
import { SaveActions } from "./versions/save_actions";
import { hasDraftCheck, withDraftCheckNav } from "./draft_check/nav";
import { getEvent, updateEventMeta } from "@/lib/supabase/events";
import { EventSavedContext } from "@/lib/events/use-event-config";
import { EVENT_ACCESS_HINT, useEventAccess } from "@/lib/events/use-event-access";
import { useWorkspace } from "../workspace/state/use_workspace";
import { isWorkspaceSection, withWorkspaceNav } from "../workspace/nav";
import { WorkspaceShell } from "../workspace/shell/workspace_shell";

// What Save Changes writes. Sections that save themselves keep other keys on the form, and those never count as unsaved.
const SAVED_KEYS = ["name", "status", "type", "date", "time", "venue", "venueId", "address", "city", "timezone", "visibility", "organizer", "summary", "coverUrl", "gallery", "seriesId", "capacity", "isListable"];
// Of those, what a version doesn't hold.
const NOT_IN_VERSIONS = ["status", "visibility", "seriesId", "isListable"];
const savedState = (form, design) => ({ form: JSON.stringify(SAVED_KEYS.map((key) => form?.[key] ?? "")), design: JSON.stringify(design) });
// A saved state with `partial` saved on top.
function savedOver(saved, partial) {
  const values = JSON.parse(saved);
  return JSON.stringify(SAVED_KEYS.map((key, i) => (key in partial ? partial[key] ?? "" : values[i])));
}
// The fields of `form` that differ from a saved state, so a save never sends back values nobody touched here.
function changedFields(form, saved) {
  const before = JSON.parse(saved);
  return Object.fromEntries(SAVED_KEYS.filter((key, i) => JSON.stringify(form[key] ?? "") !== JSON.stringify(before[i])).map((key) => [key, form[key]]));
}

export function EventDetailScreen({ event, events, onBack, onUpdate, onSaved, onDelete }) {
  const { section, setSection: setActive, openEventSection } = useWorkspaceUrl();
  const { isEnabled } = useAddons();
  const { canEdit } = useEventAccess(event?.id);
  const workspace = useWorkspace(event?.id);
  const aiReady = useAiReady(event?.projectId);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [design, setDesign] = useState(
    () => event?.pageDesign || defaultPageDesign(),
  );
  const [form, setForm] = useState(event);
  // The checklist only exists on a draft, and the builder only where AI is set up and the person may edit; an old link to either opens Overview.
  const missing = (section === "draftcheck" && !hasDraftCheck(form)) || (section === "builder" && (aiReady === false || !canEdit));
  const active = missing ? "overview" : section;
  const nav = withDraftCheckNav(withWorkspaceNav(NAV_GROUPS, workspace), form);
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState(() => savedState(form, design));
  const current = savedState(form, design);
  const designUnsaved = current.design !== baseline.design;
  const unsaved = current.form !== baseline.form || designUnsaved;
  const { leave, dialog } = useUnsavedGuard(unsaved);
  const [seedId, setSeedId] = useState(event?.id);
  if (event && event.id !== seedId) {
    setSeedId(event.id);
    setForm(event);
    setDesign(event?.pageDesign || defaultPageDesign());
    setBaseline(savedState(event, event?.pageDesign || defaultPageDesign()));
  }

  const onScreen = useRef(null);
  useEffect(() => {
    onScreen.current = { id: form?.id, baseline };
  });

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
    setBaseline((prev) => ({ ...prev, form: savedOver(prev.form, partial) }));
    onSaved?.(form.id, partial);
  };
  // Shows the event exactly as saved, with nothing left unsaved. Whoever calls this has saved everything first.
  const adopt = (saved) => {
    const nextDesign = saved.pageDesign || defaultPageDesign();
    mirrorSaved(saved);
    setDesign(nextDesign);
    setBaseline(savedState(saved, nextDesign));
  };

  // The builder saves on the server: show what it saved, and keep whatever is typed but not saved yet.
  // The last answer can land after the person has moved on, even to another event, so it goes by what is on screen by then.
  const follow = (saved) => {
    const nextDesign = saved.pageDesign || defaultPageDesign();
    onSaved?.(saved.id, saved);
    if (onScreen.current?.id !== saved.id) return;
    const since = onScreen.current.baseline;
    setForm((now) => ({ ...saved, ...changedFields(now, since.form) }));
    setDesign((now) => (JSON.stringify(now) === since.design ? nextDesign : now));
    setBaseline(savedState(saved, nextDesign));
  };
  const revert = () => patch(Object.fromEntries(JSON.parse(baseline.form).map((value, i) => [SAVED_KEYS[i], SAVED_KEYS[i].endsWith("Id") ? value || null : value])));

  // What is typed but not saved, for a version to hold, and taking that off the form once one does. Answers true when something stays unsaved.
  const pending = () => ({ fields: changedFields(form, baseline.form), metadata: designUnsaved ? { pageDesign: design } : {} });
  const putAside = () => {
    const left = Object.fromEntries(Object.entries(changedFields(form, baseline.form)).filter(([key]) => NOT_IN_VERSIONS.includes(key)));
    revert();
    patch(left);
    setDesign(JSON.parse(baseline.design));
    return Object.keys(left).length > 0;
  };

  const persistDesign = async (next) => {
    setDesign(next);
    const ok = Boolean(await updateEventMeta(form.id, { pageDesign: next }));
    if (ok) {
      mirrorSaved({ pageDesign: next });
      setBaseline((prev) => ({ ...prev, design: JSON.stringify(next) }));
    }
    return ok;
  };

  const saveFields = async (next) => {
    const changed = changedFields(next, baseline.form);
    const ok = Object.keys(changed).length ? await onUpdate?.(next.id, changed) : true;
    // Only what went out counts as saved: more may have changed while it was on its way.
    if (ok) setBaseline((prev) => ({ ...prev, form: savedOver(prev.form, changed) }));
    return ok;
  };

  // Saves everything typed so far together with `partial`.
  const commit = async (partial) => {
    const next = { ...form, ...partial, ...(designUnsaved ? { pageDesign: design } : null) };
    setForm(next);
    const designSaved = !designUnsaved || (await persistDesign(design));
    if (!designSaved) toast.error("Couldn't save the page design. Try again.");
    const ok = designSaved ? await saveFields(next) : null;
    // A status that wasn't saved goes back, so the checklist stays in reach; `false` means the checklist is what stopped it.
    if (!ok && partial.status) {
      patch({ status: form.status });
      if (ok === false) {
        const saved = await getEvent(form.id);
        if (saved?.draftCheck) adopt(saved);
        setActive("draftcheck");
      }
    }
    return ok;
  };

  // Someone may have published it since this page was opened, so look once more before it goes.
  const discardDraft = async () => {
    const saved = await getEvent(form.id);
    if (saved?.status === "Draft") return onDelete?.(form);
    if (saved) mirrorSaved({ status: saved.status });
    toast.error(saved ? "This event isn't a draft any more, so it wasn't discarded." : "Couldn't discard the draft. Try again.");
  };

  const save = async () => {
    setSaving(true);
    const [eventSaved, designSaved] = await Promise.all([
      saveFields(form),
      designUnsaved ? persistDesign(design) : true,
    ]);
    setSaving(false);
    // A failed event save has already been reported by onUpdate.
    if (!designSaved) toast.error("Couldn't save the page design. Try again.");
    else if (eventSaved) toast.success("Changes saved.");
    return Boolean(designSaved && eventSaved);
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

  if (active === "builder") {
    return (
      <EventSavedContext.Provider value={mirrorSaved}>
        <BuilderScreen key={form.id} form={form} dirty={unsaved} saving={saving} onFollow={follow} onPatch={patch} onCommit={commit} onSave={save}
          onRevert={revert} onReload={adopt} onExit={setActive} onDiscard={discardDraft} onViewLive={viewLive} pending={pending} />
      </EventSavedContext.Provider>
    );
  }

  // The builder starts from what is saved, because that is what the assistant can see.
  const openBuilder = () => leave(() => {
    revert();
    setDesign(form.pageDesign || defaultPageDesign());
    setActive("builder");
  });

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
          {aiReady && canEdit ? (
            <Button variant="outline" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground" onClick={openBuilder}>
              Build with AI
            </Button>
          ) : null}
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={viewLive}
            title="View live page"
            aria-label="View live page"
          >
            <ExternalLink className="h-4 w-4" />
          </Button>
          <SaveActions event={form} canEdit={canEdit} unsaved={unsaved} saving={saving} onSave={save} pending={pending} onPutAside={putAside} onReload={adopt} onNavigate={setActive} />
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
              hasPhonePage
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
            unsaved={unsaved}
            onReload={adopt}
            onNavigate={setActive}
            onLeave={leave}
            onPreview={() => setPreviewOpen(true)}
            onViewLive={viewLive}
            onDiscard={discardDraft}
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
