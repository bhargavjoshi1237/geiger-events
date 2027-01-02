"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Armchair, Copy, Loader2, LucideFlag, LucidePencil, LucideTrash, MoreHorizontal, Plus } from "lucide-react";

import {
  EmptyState,
  Field,
  EditorSectionHeader,
  SectionCard,
  StatusPill,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import {
  ActionMenu,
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
} from "@geiger/ui";
import { useOptionalProject } from "@/context/project-context";
import { getUser } from "@/lib/supabase/user";
import { nextSectionName } from "@/lib/seating/duplicate";
import {
  copySeatMap,
  createSeatMap,
  eventsUsingSeatMap,
  listSeatMaps,
  softDeleteSeatMap,
  updateSeatMap,
} from "@/lib/supabase/seat_maps";

import { SeatMapEditor } from "./seat_map_editor";
import { deleteMapText } from "./seat_map_words";

// Seat map configurations for a venue. A room can have several, such as end-stage or in-the-round, and each event picks one.

const SEAT_MAP_STATUS_MAP = {
  Draft: { label: "Draft", variant: "muted", dotClass: "bg-text-tertiary" },
  Active: { label: "Active", variant: "success", dotClass: "bg-emerald-400" },
  Archived: { label: "Archived", variant: "muted", dotClass: "bg-text-tertiary" },
};

const STATUS_OPTIONS = Object.keys(SEAT_MAP_STATUS_MAP);

function CreateDialog({ open, onOpenChange, onCreate }) {
  const [draft, setDraft] = useState({ name: "", status: "Draft" });

  const close = (next) => {
    if (!next) setDraft({ name: "", status: "Draft" });
    onOpenChange(next);
  };

  const submit = () => {
    if (!draft.name.trim()) {
      flagField("Name", "Give the configuration a name first.");
      return;
    }
    onCreate(draft);
    close(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md gap-0 overflow-y-auto bg-background p-0">
        <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b border-border p-5 text-left">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-subtle text-foreground">
            <Armchair className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="text-base">New configuration</DialogTitle>
            <DialogDescription className="text-xs">
              One layout of this room. You can build several and pick one per event.
            </DialogDescription>
          </div>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-4 p-5">
            <Field label="Name">
              <Input
                autoFocus
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder="e.g. End-stage concert"
              />
            </Field>
            <Field label="Status">
              <Select
                value={draft.status}
                onValueChange={(v) => setDraft((d) => ({ ...d, status: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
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
              type="submit"
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" /> Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SeatMapsSection({ venue, headerItem }) {
  const projectId = useOptionalProject()?.projectId ?? null;
  const [maps, setMaps] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [openId, setOpenId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [userId, setUserId] = useState(null);
  // The map being copied, or checked before it is deleted: { id, text }.
  const [busy, setBusy] = useState(null);
  const { confirm, dialog: confirmDialog } = useConfirm();

  // Bumping the token re-runs the fetch effect; handlers use it to reconcile
  // after a failed write rather than calling the loader directly.
  const [reloadToken, setReloadToken] = useState(0);
  const reload = () => setReloadToken((t) => t + 1);

  useEffect(() => {
    if (!venue?.id) return undefined;
    let alive = true;
    listSeatMaps(venue.id).then((rows) => {
      if (!alive) return;
      setMaps(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [venue?.id, projectId, reloadToken, attempt, setLoadFailed]);

  const openMap = useMemo(() => maps.find((m) => m.id === openId) || null, [maps, openId]);

  const handleCreate = async (draft) => {
    const optimistic = {
      id: crypto.randomUUID(),
      venueId: venue.id,
      projectId,
      name: draft.name.trim(),
      status: draft.status,
      config: {},
      createdBy: userId,
    };
    setMaps((prev) => [optimistic, ...prev]);
    const created = await createSeatMap(optimistic);
    if (!created) {
      setMaps((prev) => prev.filter((m) => m.id !== optimistic.id));
      toast.error("Couldn't create the configuration.");
      return;
    }
    setMaps((prev) => prev.map((m) => (m.id === created.id ? created : m)));
    toast.success("Configuration created.");
    setOpenId(created.id);
  };

  const handleStatus = (map, status) => {
    setMaps((prev) => prev.map((m) => (m.id === map.id ? { ...m, status } : m)));
    updateSeatMap(map.id, { status }).then((row) => {
      if (!row) toast.error("Couldn't update the status.");
    });
  };

  const handleCopy = async (map) => {
    setBusy({ id: map.id, text: "Copying the sections and seats…" });
    const copy = await copySeatMap(map.id, { name: nextSectionName(map.name || "Configuration", maps.map((m) => m.name)), createdBy: userId });
    setBusy(null);
    if (!copy) {
      toast.error("Couldn't duplicate the configuration.");
      return;
    }
    setMaps((prev) => [copy, ...prev]);
    toast.success(`${copy.name} is ready to edit.`);
  };

  const handleDelete = async (map) => {
    const name = map.name || "this configuration";
    setBusy({ id: map.id, text: "Checking which events use it…" });
    const events = await eventsUsingSeatMap(map.id);
    setBusy(null);
    if (!events) {
      toast.error(`Couldn't check which events use ${name}, so it can't be deleted right now. Try again.`);
      return;
    }
    const sure = await confirm({
      title: `Delete ${name}?`,
      description: deleteMapText(events),
      action: "Delete Configuration",
      destructive: true,
    });
    if (!sure) return;
    setMaps((prev) => prev.filter((m) => m.id !== map.id));
    const ok = await softDeleteSeatMap(map.id);
    if (!ok) {
      toast.error("Couldn't delete the configuration.");
      reload();
      return;
    }
    toast.success("Configuration deleted.");
  };

  if (openMap) {
    return <SeatMapEditor key={openMap.id} mapId={openMap.id} onBack={() => setOpenId(null)} />;
  }

  const header = (
    <EditorSectionHeader
      title={headerItem?.label || "Seat maps"}
      description={headerItem?.desc}
      action={
        <Button
          className="bg-primary text-primary-foreground hover:bg-primary/90"
          disabled={loadFailed || loading}
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4" /> New Configuration
        </Button>
      }
    />
  );

  if (loadFailed) {
    return (
      <div className="space-y-6">
        {header}
        <LoadError what="your seat maps" onRetry={retryLoad} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        {header}
        <div className="flex h-40 items-center justify-center text-text-secondary">
          <LogoLoading size={40} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <SectionCard>
        {maps.length === 0 ? (
          <EmptyState
            icon={Armchair}
            title="No seat maps yet"
            description="Add a configuration to lay out sections, rows and seats for this venue."
            action={
              <Button
                className="bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4" /> New Configuration
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {maps.map((map) => (
              <li key={map.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => setOpenId(map.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-medium text-foreground">
                    {map.name || "Untitled configuration"}
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {busy?.id === map.id ? busy.text : "Open The Floor Editor"}
                  </span>
                </button>
                <StatusPill status={map.status} map={SEAT_MAP_STATUS_MAP} />
                <ActionMenu
                  label={`Actions for ${map.name}`}
                  icon={busy?.id === map.id ? Loader2 : MoreHorizontal}
                  triggerClassName={busy?.id === map.id ? "[&_svg]:animate-spin" : undefined}
                  disabled={Boolean(busy)}
                  items={[
                    {
                      icon: LucidePencil,
                      label: "Open Editor",
                      onSelect: () => setOpenId(map.id),
                    },
                    {
                      icon: Copy,
                      label: "Duplicate",
                      onSelect: () => handleCopy(map),
                    },
                    ...STATUS_OPTIONS.filter((s) => s !== map.status).map((s) => ({
                      key: s,
                      icon: LucideFlag,
                      label: `Mark ${s}`,
                      onSelect: () => handleStatus(map, s),
                    })),
                    { separator: true },
                    {
                      icon: LucideTrash,
                      label: "Delete",
                      variant: "destructive",
                      onSelect: () => handleDelete(map),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}

        <CreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreate={handleCreate} />
        {confirmDialog}
      </SectionCard>
    </div>
  );
}

export default SeatMapsSection;
