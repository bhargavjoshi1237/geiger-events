"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Pencil, Copy, Plus, Trash2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  EditorHeader,
  EditorShell,
} from "@/components/internal/shared/editor_shell";
import {
  DataTable,
  EmptyState,
  Field,
  LoadError,
  ScreenHeader,
  SearchInput,
  StatsBar,
  Toolbar,
} from "@/components/internal/shared/screen_kit";
import { ActionMenu, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { useProject } from "@/context/project-context";
import { getUser } from "@/lib/supabase/user";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { putBack, settle } from "@/lib/settle";
import { FieldControl, FieldSection, readField, fieldPatch } from "./record_fields";

const emptyDraft = (mod) => ({
  name: "",
  status: mod.defaults.status,
  coverUrl: "",
  startsAt: "",
  endsAt: "",
  config: { ...mod.defaults.config },
});

async function fetchPresence(ids) {
  if (!ids.length) return {};
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/live/stats/bulk?roomIds=${ids.join(",")}`);
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

function CreateRecordDialog({ mod, projectId, open, onOpenChange, onCreate }) {
  const [draft, setDraft] = useState(() => emptyDraft(mod));
  const [nameError, setNameError] = useState("");
  const Icon = mod.icon;
  const values = { ...draft, projectId, deferUploads: true };
  const RICH_TYPES = new Set(["audience", "access", "image"]);
  const basicFields = mod.createFields.filter((f) => !RICH_TYPES.has(f.type));
  const richFields = mod.createFields.filter((f) => RICH_TYPES.has(f.type));

  const onFieldValue = (field) => (val) => {
    if (field.key === "name") setNameError("");
    setDraft((d) => ({ ...d, ...fieldPatch(field, d, val) }));
  };

  const close = (o) => {
    if (!o) {
      if (draft.coverUrl?.preview) URL.revokeObjectURL(draft.coverUrl.preview);
      setDraft(emptyDraft(mod));
      setNameError("");
    }
    onOpenChange(o);
  };

  const submit = () => {
    if (!draft.name.trim()) {
      setNameError(`Give your ${mod.singular.toLowerCase()} a name first.`);
      return;
    }
    onCreate(draft);
    setDraft(emptyDraft(mod));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden bg-background p-0">
        <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b border-border p-5 text-left">
          {Icon ? (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-subtle text-foreground">
              <Icon className="h-5 w-5" />
            </div>
          ) : null}
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="text-base">{mod.createLabel}</DialogTitle>
            <DialogDescription className="text-xs">
              Set the essentials now — you can fill in the rest in the editor.
            </DialogDescription>
          </div>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="max-h-[60vh] overflow-y-auto">
            {basicFields.length ? (
              <div className="grid gap-4 p-5">
                {basicFields.map((field) => (
                  <Field
                    key={field.key}
                    label={field.label}
                    hint={field.hint}
                    error={field.key === "name" ? nameError : undefined}
                  >
                    <FieldControl
                      field={field}
                      value={readField(field, draft)}
                      values={values}
                      onValue={onFieldValue(field)}
                    />
                  </Field>
                ))}
              </div>
            ) : null}

            {richFields.map((field) => (
              <div
                key={field.key}
                className="space-y-3 border-t border-border bg-surface-subtle/30 p-5"
              >
                <div>
                  <p className="text-sm font-medium text-foreground">{field.label}</p>
                  {field.hint ? (
                    <p className="mt-0.5 text-xs text-text-secondary">{field.hint}</p>
                  ) : null}
                </div>
                <FieldControl
                  field={field}
                  value={readField(field, draft)}
                  values={values}
                  onValue={onFieldValue(field)}
                />
              </div>
            ))}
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
              <Plus className="h-4 w-4" /> {mod.createLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordDetail({ mod, record, onBack, onUpdate, onDelete }) {
  const [form, setForm] = useState(record);
  const [seedId, setSeedId] = useState(record?.id);
  const [saving, setSaving] = useState(false);
  if (record && record.id !== seedId) {
    setSeedId(record.id);
    setForm(record);
  }

  const isRich = mod.detail.depth === "rich";
  const Hero = mod.detail.hero || null;
  const heroOwnsTitle = Boolean(Hero) && mod.detail.heroOwnsTitle !== false;
  const TitleBadges = mod.detail.titleBadges || null;
  const nav = useMemo(() => (isRich ? mod.detail.nav : []), [isRich, mod]);

  const isDirty = useMemo(() => {
    try {
      return JSON.stringify(form) !== JSON.stringify(record);
    } catch {
      return true;
    }
  }, [form, record]);

  const { leave, dialog: leaveDialog } = useUnsavedGuard(Boolean(record) && isDirty);

  if (!record) return null;

  const patch = (partial) => setForm((f) => ({ ...f, ...partial }));
  const commit = (partial) => {
    const next = { ...form, ...partial };
    setForm(next);
    return onUpdate?.(next);
  };
  const save = async () => {
    if (!isDirty || saving) return;
    setSaving(true);
    try {
      // onUpdate reports its own failure, so only a real save earns the confirmation.
      if (await onUpdate?.(form)) toast.success("Changes saved.");
    } finally {
      setSaving(false);
    }
  };

  const header = {
    back: { label: mod.title, onClick: () => leave(onBack) },
    title: heroOwnsTitle
      ? null
      : form.name || `Untitled ${mod.singular.toLowerCase()}`,
    status: heroOwnsTitle ? null : form.status,
    statusMap: mod.statusMap,
    badges:
      !heroOwnsTitle && TitleBadges ? <TitleBadges record={form} /> : null,
    actions: (
      <>
        <Button
          variant="outline"
          className="border-border bg-transparent text-red-700 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300"
          onClick={() => onDelete?.(record)}
        >
          <Trash2 className="h-4 w-4" /> Delete
        </Button>
        <Button
          className="bg-primary text-primary-foreground hover:bg-primary/90"
          disabled={!isDirty || saving}
          onClick={save}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {saving ? "Saving…" : "Save Changes"}
        </Button>
      </>
    ),
  };

  const hero = Hero ? <Hero record={form} commit={commit} /> : null;

  // Flat records have no sections to navigate — just the header and panels.
  if (!isRich) {
    return (
      <MainScreenWrapper>
        <EditorHeader {...header} />
        {hero}
        <div className="w-full max-w-3xl space-y-10 pt-2">
          {mod.detail.panels.map((panel) => (
            <FieldSection
              key={panel.title}
              bare
              title={panel.title}
              description={panel.description}
              fields={panel.fields}
              values={form}
              onPatch={patch}
            />
          ))}
        </div>
        {leaveDialog}
      </MainScreenWrapper>
    );
  }

  return (
    <EditorShell
      {...header}
      nav={nav}
      beforeBody={hero}
      after={leaveDialog}
      defaultSection={nav[0]?.key}
    >
      {({ activeItem: item }) =>
        item.render ? (
          item.render({ record: form, patch, commit })
        ) : (
          <FieldSection fields={item.fields} values={form} onPatch={patch} bare />
        )
      }
    </EditorShell>
  );
}

// `headerActions` leads the header's action row (e.g. a screen's own view switcher). As a function it gets { reload }, which reads the list again.
export function RecordsScreen({ mod, api, headerActions = null }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(() =>
    Object.fromEntries(mod.filters.map((f) => [f.key, "all"])),
  );
  const [sorts, setSorts] = useState(() =>
    Object.fromEntries((mod.sorts || []).map((s) => [s.key, "none"])),
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const { recordId, openRecord, closeRecord } = useWorkspaceUrl();
  const { projectId } = useProject();
  const [userId, setUserId] = useState(null);
  const [presence, setPresence] = useState({});

  const selectedRecord = useMemo(
    () => (recordId ? records.find((r) => r.id === recordId) || null : null),
    [recordId, records],
  );

  useEffect(() => {
    let alive = true;
    api.list(projectId, mod.key).then((rows) => {
      if (!alive) return;
      setLoadFailed(Boolean(projectId) && !rows);
      setRecords(rows ?? []);
      setLoading(false);
      if (!mod.usesPresence) return;
      fetchPresence((rows ?? []).map((r) => r.id)).then((p) => alive && setPresence(p));
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, api, mod.key, mod.usesPresence, attempt]);

  const reload = () => setAttempt((n) => n + 1);
  const retry = () => {
    setLoading(true);
    reload();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      for (const f of mod.filters) {
        const val = filters[f.key];
        if (val && val !== "all" && f.get(r) !== val) return false;
      }
      if (q && !mod.search(r).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [records, search, filters, mod]);

  const stats = useMemo(() => mod.stats(records, { presence }), [records, mod, presence]);

  const sorted = useMemo(() => {
    let list = filtered;
    for (const s of mod.sorts || []) {
      const dir = sorts[s.key];
      if (dir !== "asc" && dir !== "desc") continue;
      list = [...list].sort((a, b) => {
        const diff = (Number(s.get(a)) || 0) - (Number(s.get(b)) || 0);
        return dir === "asc" ? diff : -diff;
      });
    }
    return list;
  }, [filtered, sorts, mod]);

  const rows = useMemo(
    () =>
      mod.usesPresence
        ? sorted.map((r) => ({ ...r, _presence: presence[r.id] || null }))
        : sorted,
    [sorted, presence, mod],
  );

  const persistCreate = async (record, pending, success) => {
    let saved = null;
    const ok = await settle(api.create(record), {
      success,
      error: `Couldn't save "${record.name}". Check your connection and add it again.`,
      undo: () => setRecords((prev) => prev.filter((r) => r.id !== record.id)),
      onSaved: (row) => {
        saved = row;
      },
    });
    if (!ok) return;
    let next = saved;
    if (pending) {
      const res = await pending.upload(saved.id, pending.file);
      URL.revokeObjectURL(pending.preview);
      if (res?.url) {
        next = { ...saved, coverUrl: res.url };
        api.update(saved.id, { coverUrl: res.url });
      } else {
        toast.error("Saved, but the image couldn't be uploaded. Open it to try again.");
      }
    }
    setRecords((prev) => prev.map((r) => (r.id === next.id ? next : r)));
  };

  const handleCreate = (draft) => {
    const imageField = mod.createFields.find((f) => f.type === "image");
    const pending =
      draft.coverUrl?.file && imageField?.upload
        ? { ...draft.coverUrl, upload: imageField.upload }
        : null;
    const record = {
      id: crypto.randomUUID(),
      module: mod.key,
      name: draft.name.trim(),
      status: draft.status,
      coverUrl: pending ? pending.preview : draft.coverUrl || "",
      startsAt: draft.startsAt || null,
      endsAt: draft.endsAt || null,
      config: draft.config,
      createdBy: userId,
      projectId,
    };
    setRecords((prev) => [record, ...prev]);
    persistCreate(
      { ...record, coverUrl: pending ? "" : record.coverUrl },
      pending,
      `"${record.name}" added.`,
    );
  };

  // On failure the saved copy comes back, so the editor still shows the edits as unsaved and Save can be retried.
  const handleUpdate = (updated) => {
    const before = records.find((r) => r.id === updated.id);
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    return api
      .update(updated.id, {
        name: updated.name,
        status: updated.status,
        coverUrl: updated.coverUrl,
        startsAt: updated.startsAt ?? "",
        endsAt: updated.endsAt ?? "",
        config: updated.config,
      })
      .then((saved) => {
        if (!saved) {
          setRecords((prev) => prev.map((r) => (r === updated && before ? before : r)));
          toast.error("Couldn't save your changes. Check your connection and try again.");
        }
        return saved;
      });
  };

  const handleDelete = (record) => {
    const index = records.findIndex((r) => r.id === record.id);
    setDeleteTarget(null);
    setRecords((prev) => prev.filter((r) => r.id !== record.id));
    settle(api.remove(record.id), {
      success: `Deleted "${record.name}".`,
      error: `Couldn't delete "${record.name}", so it's back in the list. Try again.`,
      undo: () => setRecords((prev) => putBack(prev, record, index)),
    });
    if (record.id === selectedRecord?.id) closeRecord();
  };

  const handleDuplicate = (record) => {
    const copy = {
      ...record,
      id: crypto.randomUUID(),
      name: `${record.name} (copy)`,
      coverUrl: "",
      createdBy: userId,
      projectId,
    };
    setRecords((prev) => [copy, ...prev]);
    persistCreate(copy, null, `Duplicated "${record.name}".`);
  };

  const columns = [
    ...mod.columns,
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (r) => (
        <ActionMenu
          label={`Actions for ${r.name}`}
          items={[
            { icon: Pencil, label: "Edit", onSelect: () => openRecord(r.id) },
            { icon: Copy, label: "Duplicate", onSelect: () => handleDuplicate(r) },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: () => setDeleteTarget(r),
            },
          ]}
        />
      ),
    },
  ];

  const deleteDialog = (
    <Dialog
      open={!!deleteTarget}
      onOpenChange={(open) => !open && setDeleteTarget(null)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {mod.singular.toLowerCase()}</DialogTitle>
          <DialogDescription>
            Are you sure you want to delete{" "}
            <span className="font-medium text-foreground">{deleteTarget?.name}</span>?
            This action can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button
            className="bg-red-500/90 text-white hover:bg-red-500"
            onClick={() => handleDelete(deleteTarget)}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (selectedRecord) {
    return (
      <>
        <RecordDetail
          mod={mod}
          record={selectedRecord}
          onBack={() => {
            closeRecord();
            if (mod.reloadOnBack) reload();
          }}
          onUpdate={handleUpdate}
          onDelete={setDeleteTarget}
        />
        {deleteDialog}
      </>
    );
  }

  const EmptyIcon = mod.icon;
  const hasFilters = search || Object.values(filters).some((v) => v !== "all");

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title={mod.title}
        description={mod.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {typeof headerActions === "function" ? headerActions({ reload }) : headerActions}
            {mod.settingsAction ? (
              <mod.settingsAction api={api} projectId={projectId} />
            ) : null}
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4" /> {mod.createLabel}
            </Button>
          </div>
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex items-center gap-2">
          {mod.filters.map((f) => (
            <FilterDropdown
              key={f.key}
              value={filters[f.key]}
              onValueChange={(v) => setFilters((prev) => ({ ...prev, [f.key]: v }))}
              options={f.options}
              height="h-9"
            />
          ))}
          {(mod.sorts || []).map((s) => (
            <FilterDropdown
              key={s.key}
              value={sorts[s.key]}
              onValueChange={(v) => setSorts((prev) => ({ ...prev, [s.key]: v }))}
              options={s.options}
              height="h-9"
            />
          ))}
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={mod.searchPlaceholder}
        />
      </Toolbar>

      {loading ? (
        <LoadingArea panel label={`Loading ${mod.title.toLowerCase()}`} />
      ) : loadFailed ? (
        <LoadError what={mod.title.toLowerCase()} onRetry={retry} />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          getRowKey={(r) => r.id}
          onRowClick={(r) => openRecord(r.id)}
          empty={
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={EmptyIcon}
                title={
                  records.length
                    ? "No results match your filters"
                    : `No ${mod.title.toLowerCase()} yet`
                }
                description={
                  records.length
                    ? "Try clearing the search or filters."
                    : `Add your first ${mod.singular.toLowerCase()} to get started.`
                }
                action={
                  hasFilters && records.length ? (
                    <Button
                      variant="outline"
                      className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                      onClick={() => {
                        setSearch("");
                        setFilters(
                          Object.fromEntries(mod.filters.map((f) => [f.key, "all"])),
                        );
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : (
                    <Button
                      className="bg-primary text-primary-foreground hover:bg-primary/90"
                      onClick={() => setCreateOpen(true)}
                    >
                      <Plus className="h-4 w-4" /> {mod.createLabel}
                    </Button>
                  )
                }
              />
            </div>
          }
        />
      )}

      <CreateRecordDialog
        mod={mod}
        projectId={projectId}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={handleCreate}
      />

      {deleteDialog}
    </MainScreenWrapper>
  );
}
