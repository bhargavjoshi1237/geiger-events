"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ListChecks, Pencil, Plus, Trash2, Users, X } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  StatsBar,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { ListPagination, usePagination } from "@/components/internal/shared/pagination";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@geiger/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { cn } from "@/lib/utils";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { listContacts, listGuests } from "@/lib/supabase/contacts";
import {
  listSegments,
  createSegment,
  updateSegment,
  softDeleteSegment,
  isSegmentMember,
} from "@/lib/supabase/segments";
import { getUser } from "@/lib/supabase/user";
import { putBack, settle } from "@/lib/settle";
import {
  CONTACT_STATUS_VALUES,
  SEGMENT_COLOR_MAP,
  SEGMENT_COLOR_OPTIONS,
  SEGMENT_OP_LABELS,
  SEGMENT_RULE_FIELDS,
  initials,
} from "./constants";

import { LogoLoading } from "@geiger/ui";
const FIELD_BY_VALUE = Object.fromEntries(
  SEGMENT_RULE_FIELDS.map((f) => [f.value, f]),
);

const emptyRule = () => ({ field: "status", op: "is", value: "Active" });

export function SegmentsScreen() {
  const [segments, setSegments] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [events, setEvents] = useState([]);
  const [attendingEmails, setAttendingEmails] = useState(new Set());
  const [eventsByEmail, setEventsByEmail] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [membersOf, setMembersOf] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [userId, setUserId] = useState(null);
  const { projectId } = useProject();

  useEffect(() => {
    let alive = true;
    Promise.all([
      listSegments(projectId),
      listContacts(projectId),
      listEvents(projectId),
      listGuests(projectId),
    ]).then(([segs, cs, evs, guests]) => {
      if (!alive) return;
      setSegments(segs ?? []);
      setContacts(cs ?? []);
      setEvents(evs ?? []);
      const emails = new Set();
      const byEmail = new Map();
      for (const g of guests ?? []) {
        const key = String(g.email || "").toLowerCase();
        if (!key) continue;
        emails.add(key);
        byEmail.set(key, g.eventIds || []);
      }
      setAttendingEmails(emails);
      setEventsByEmail(byEmail);
      setLoadFailed(Boolean(projectId) && !segs);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const ctx = useMemo(
    () => ({ attendingEmails, eventsByEmail }),
    [attendingEmails, eventsByEmail],
  );

  const countMembers = (segment) =>
    contacts.filter((c) => isSegmentMember(segment, c, ctx)).length;
  const stats = useMemo(() => {
    const counts = segments.map((s) => countMembers(s));
    const largest = counts.length ? Math.max(...counts) : 0;
    const reachable = contacts.filter((c) =>
      segments.some((s) => isSegmentMember(s, c, ctx)),
    ).length;
    const avg = counts.length
      ? Math.round(counts.reduce((a, b) => a + b, 0) / counts.length)
      : 0;
    return [
      { label: "Segments", value: segments.length.toLocaleString("en-US") },
      { label: "Largest", value: largest.toLocaleString("en-US") },
      { label: "Reachable", value: reachable.toLocaleString("en-US") },
      { label: "Avg size", value: avg.toLocaleString("en-US") },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, contacts, ctx]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter(
      (s) =>
        (s.name || "").toLowerCase().includes(q) ||
        (s.description || "").toLowerCase().includes(q),
    );
  }, [segments, search]);

  const pager = usePagination(filtered, { resetKey: search });

  const openCreate = () => {
    setEditing({ name: "", description: "", color: "slate", rules: [emptyRule()] });
    setEditorOpen(true);
  };
  const openEdit = (seg) => {
    setEditing({ ...seg, rules: seg.rules.length ? seg.rules : [emptyRule()] });
    setEditorOpen(true);
  };

  const handleSave = (draft) => {
    const clean = {
      name: draft.name.trim() || "Untitled segment",
      description: draft.description || "",
      color: draft.color || "slate",
      rules: draft.rules || [],
    };
    if (draft.id) {
      const before = segments.find((s) => s.id === draft.id);
      setSegments((prev) =>
        prev.map((s) => (s.id === draft.id ? { ...s, ...clean } : s)),
      );
      settle(updateSegment(draft.id, clean), {
        success: "Segment updated.",
        error: `Couldn't save "${clean.name}". The last saved version is back.`,
        undo: () => setSegments((prev) => prev.map((s) => (s.id === draft.id ? before : s))),
      });
    } else {
      const seg = {
        id: crypto.randomUUID(),
        projectId,
        createdBy: userId,
        createdAt: new Date().toISOString(),
        ...clean,
      };
      setSegments((prev) => [seg, ...prev]);
      settle(createSegment(seg), {
        success: "Segment created.",
        error: `Couldn't create "${seg.name}". Try again.`,
        undo: () => setSegments((prev) => prev.filter((s) => s.id !== seg.id)),
        onSaved: (saved) => setSegments((prev) => prev.map((s) => (s.id === saved.id ? saved : s))),
      });
    }
    setEditorOpen(false);
    setEditing(null);
  };

  const handleDelete = (seg) => {
    const index = segments.findIndex((s) => s.id === seg.id);
    setSegments((prev) => prev.filter((s) => s.id !== seg.id));
    settle(softDeleteSegment(seg.id), {
      success: "Segment deleted.",
      error: `Couldn't delete "${seg.name}". Try again.`,
      undo: () => setSegments((prev) => putBack(prev, seg, index)),
    });
  };

  const members = membersOf
    ? contacts.filter((c) => isSegmentMember(membersOf, c, ctx))
    : [];

  const columns = [
    {
      key: "name",
      header: "Name",
      render: (seg) => (
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "inline-block h-2.5 w-2.5 shrink-0 rounded-full border",
              SEGMENT_COLOR_MAP[seg.color] || SEGMENT_COLOR_MAP.slate,
            )}
          />
          <div className="min-w-0">
            <span className="block truncate font-medium text-foreground">{seg.name}</span>
            {seg.description ? (
              <span className="block truncate text-xs text-text-secondary">
                {seg.description}
              </span>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: "rules",
      header: "Rules",
      render: (seg) => {
        const rules = seg.rules || [];
        return rules.length ? (
          <div className="flex flex-wrap items-center gap-1">
            {rules.slice(0, 3).map((r, i) => (
              <Badge key={i} variant="neutral">
                {FIELD_BY_VALUE[r.field]?.label || r.field}
              </Badge>
            ))}
            {rules.length > 3 ? (
              <span className="text-xs text-text-tertiary">+{rules.length - 3}</span>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-text-tertiary">All contacts</span>
        );
      },
    },
    {
      key: "members",
      header: "Members",
      align: "right",
      className: "text-right",
      render: (seg) => {
        const count = countMembers(seg);
        return (
          <span className="tabular-nums text-sm font-medium text-foreground">
            {count.toLocaleString("en-US")}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (seg) => (
        <ActionMenu
          label="Segment actions"
          items={[
            { icon: Users, label: "View members", onSelect: () => setMembersOf(seg) },
            { icon: Pencil, label: "Edit rules", onSelect: () => openEdit(seg) },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: () => setDeleteTarget(seg),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Segments"
        description="Saved audience filters. Membership recomputes live as your contacts change — build a rule, reuse it anywhere."
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={openCreate}
          >
            <Plus className="h-4 w-4" /> New segment
          </Button>
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search segments…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your segments" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading segments" />
        </div>
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(seg) => seg.id}
            onRowClick={(seg) => setMembersOf(seg)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={ListChecks}
                  title={segments.length ? "No matches" : "No segments yet"}
                  description={
                    segments.length
                      ? "Try a different search."
                      : "Group your contacts by status, tags, consent, or event attendance — then reuse the segment for exports and campaigns."
                  }
                  action={
                    segments.length ? (
                      <Button
                        variant="outline"
                        className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                        onClick={() => setSearch("")}
                      >
                        Clear search
                      </Button>
                    ) : (
                      <Button
                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={openCreate}
                      >
                        <Plus className="h-4 w-4" /> New segment
                      </Button>
                    )
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="segments" />
        </div>
      )}

      <SegmentEditor
        open={editorOpen}
        onOpenChange={(o) => {
          setEditorOpen(o);
          if (!o) setEditing(null);
        }}
        editing={editing}
        events={events}
        onSave={handleSave}
      />

      <Sheet open={!!membersOf} onOpenChange={(o) => !o && setMembersOf(null)}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border">
            <SheetTitle>{membersOf?.name}</SheetTitle>
            <SheetDescription>
              {members.length} {members.length === 1 ? "member" : "members"} · live
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-3">
            {members.length ? (
              <div className="space-y-1.5">
                {members.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center gap-3 rounded-lg border border-border bg-surface-card px-3 py-2"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle text-xs font-semibold text-foreground">
                      {initials(c.name, c.email) || "?"}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {c.name || "Unnamed"}
                      </p>
                      <p className="truncate text-xs text-text-secondary">
                        {c.email || "No email"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-text-tertiary">
                No contacts match this segment yet.
              </p>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete segment</DialogTitle>
            <DialogDescription>
              Delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>
              ? Your contacts aren&apos;t affected — only this saved filter.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                handleDelete(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

function SegmentEditor({ open, onOpenChange, editing, events, onSave }) {
  const [draft, setDraft] = useState(null);
  const [seed, setSeed] = useState(null);

  const editingKey = editing ? editing.id || "new" : null;
  if (open && editingKey !== seed) {
    setSeed(editingKey);
    setDraft(
      editing || { name: "", description: "", color: "slate", rules: [emptyRule()] },
    );
  }

  if (!draft) return null;

  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const setRule = (i, patch) =>
    setDraft((d) => ({
      ...d,
      rules: d.rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)),
    }));

  const addRule = () =>
    setDraft((d) => ({ ...d, rules: [...d.rules, emptyRule()] }));
  const removeRule = (i) =>
    setDraft((d) => ({ ...d, rules: d.rules.filter((_, idx) => idx !== i) }));

  const changeField = (i, field) => {
    const def = FIELD_BY_VALUE[field];
    const op = def?.ops?.[0] || "is";
    let value = "";
    if (def?.input === "status") value = "Active";
    else if (def?.input === "bool") value = "true";
    else if (def?.input === "event") value = events[0]?.id || "";
    setRule(i, { field, op, value });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-background">
        <DialogHeader>
          <DialogTitle>{draft.id ? "Edit segment" : "New segment"}</DialogTitle>
          <DialogDescription>
            Contacts matching <span className="font-medium text-foreground">all</span>{" "}
            of these rules are members. Membership updates automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-[1fr_auto] gap-4">
            <Field label="Name" htmlFor="seg-name">
              <Input
                id="seg-name"
                value={draft.name}
                onChange={(e) => set("name")(e.target.value)}
                placeholder="e.g. VIPs attending"
              />
            </Field>
            <Field label="Color">
              <Select value={draft.color} onValueChange={set("color")}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEGMENT_COLOR_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field label="Description">
            <Input
              value={draft.description}
              onChange={(e) => set("description")(e.target.value)}
              placeholder="Optional"
            />
          </Field>

          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">Rules</p>
            <div className="space-y-2">
              {draft.rules.map((rule, i) => (
                <RuleRow
                  key={i}
                  rule={rule}
                  events={events}
                  onChangeField={(field) => changeField(i, field)}
                  onChange={(patch) => setRule(i, patch)}
                  onRemove={() => removeRule(i)}
                  removable={draft.rules.length > 1}
                />
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={addRule}
            >
              <Plus className="h-4 w-4" /> Add rule
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => onSave(draft)}
          >
            {draft.id ? "Save segment" : "Create segment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RuleRow({ rule, events, onChangeField, onChange, onRemove, removable }) {
  const def = FIELD_BY_VALUE[rule.field] || SEGMENT_RULE_FIELDS[0];
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-card p-2">
      <Select value={rule.field} onValueChange={onChangeField}>
        <SelectTrigger aria-label="Field" className="w-40 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SEGMENT_RULE_FIELDS.map((f) => (
            <SelectItem key={f.value} value={f.value}>
              {f.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={rule.op} onValueChange={(v) => onChange({ op: v })}>
        <SelectTrigger aria-label="Condition" className="w-24 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {def.ops.map((op) => (
            <SelectItem key={op} value={op}>
              {SEGMENT_OP_LABELS[op] || op}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="min-w-0 flex-1">
        {def.input === "status" ? (
          <Select value={rule.value} onValueChange={(v) => onChange({ value: v })}>
            <SelectTrigger aria-label="Status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CONTACT_STATUS_VALUES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : def.input === "bool" ? (
          <Select
            value={String(rule.value)}
            onValueChange={(v) => onChange({ value: v })}
          >
            <SelectTrigger aria-label="Value" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="true">Yes</SelectItem>
              <SelectItem value="false">No</SelectItem>
            </SelectContent>
          </Select>
        ) : def.input === "event" ? (
          <Select value={rule.value} onValueChange={(v) => onChange({ value: v })}>
            <SelectTrigger aria-label="Event" className="w-full">
              <SelectValue placeholder="Select event" />
            </SelectTrigger>
            <SelectContent>
              {events.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            value={rule.value}
            onChange={(e) => onChange({ value: e.target.value })}
            placeholder="Value"
          />
        )}
      </div>

      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!removable}
        className="shrink-0 text-text-tertiary hover:text-red-700 dark:hover:text-red-300"
        onClick={onRemove}
        aria-label="Remove rule"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

export default SegmentsScreen;
