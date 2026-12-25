"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Workflow as WorkflowIcon, Copy, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { ActionMenu } from "@geiger/ui/action-menu";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";

import {
  listWorkflows,
  createWorkflow,
  updateWorkflow,
  softDeleteWorkflow,
} from "@/lib/supabase/workflows";
import { listEvents } from "@/lib/supabase/events";
import { getUser } from "@/lib/supabase/user";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { putBack, settle } from "@/lib/settle";
import { workflowProblems } from "@/lib/workflows/check";
import { useProject } from "@/context/project-context";

import {
  WORKFLOW_STATUS_MAP,
  SCOPE_MAP,
  STATUS_FILTER_OPTIONS,
  TRIGGER_FILTER_OPTIONS,
  TRIGGER_CATALOG,
  catalogEntry,
  defaultConfig,
  formatRelativeDate,
} from "./constants";
import { WorkflowBuilderScreen } from "./workflow_builder";

const EMPTY_DRAFT = {
  name: "",
  trigger: "ticket.purchased",
  scope: "workspace",
  eventId: "",
};

const newId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `wf_${Math.random().toString(36).slice(2)}`;

const stepId = () => `step_${newId()}`;

function CreateWorkflowDialog({ open, onOpenChange, onCreate, events }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = () => {
    if (!draft.name.trim()) {
      flagField("Workflow name", "Give your workflow a name first.");
      return;
    }
    if (draft.scope === "event" && !draft.eventId) {
      flagField("Event", "Pick an event for an event-scoped workflow.");
      return;
    }
    onCreate(draft);
    setDraft(EMPTY_DRAFT);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-background">
        <DialogHeader>
          <DialogTitle>Create workflow</DialogTitle>
          <DialogDescription>
            Pick a trigger to start — you can add conditions and actions in the
            builder.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="grid gap-4"
        >
          <Field label="Workflow name" htmlFor="wf-name">
            <Input
              id="wf-name"
              value={draft.name}
              onChange={(e) => set("name")(e.target.value)}
              placeholder="e.g. VIP welcome on purchase"
            />
          </Field>

          <Field label="Trigger" hint="The event action that starts this workflow.">
            <Select value={draft.trigger} onValueChange={set("trigger")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TRIGGER_CATALOG.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Scope">
              <Select value={draft.scope} onValueChange={set("scope")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="workspace">All Events (workspace)</SelectItem>
                  <SelectItem value="event">A specific event</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {draft.scope === "event" ? (
              <Field label="Event">
                <Select value={draft.eventId} onValueChange={set("eventId")}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select event" />
                  </SelectTrigger>
                  <SelectContent>
                    {(events || []).map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
          </div>
        </form>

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
            onClick={submit}
          >
            Create workflow
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AllWorkflowsScreen() {
  const [workflows, setWorkflows] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [trigger, setTrigger] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [userId, setUserId] = useState(null);

  const { workflowId, openWorkflow, closeWorkflow } = useWorkspaceUrl();
  const { projectId } = useProject();

  const eventName = useMemo(() => {
    const map = new Map((events || []).map((e) => [e.id, e.name]));
    return (id) => map.get(id) || "";
  }, [events]);

  const selected = useMemo(
    () => (workflowId ? workflows.find((w) => w.id === workflowId) || null : null),
    [workflowId, workflows],
  );

  useEffect(() => {
    let alive = true;
    listWorkflows(projectId).then((rows) => {
      if (!alive) return;
      setWorkflows(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    listEvents(projectId).then((rows) => alive && setEvents(rows ?? []));
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const filtered = useMemo(() => {
    return workflows.filter((w) => {
      if (status !== "all" && w.status !== status) return false;
      if (trigger !== "all" && w.trigger !== trigger) return false;
      if (search) {
        const t = catalogEntry(w.trigger)?.label || "";
        if (!`${w.name} ${t}`.toLowerCase().includes(search.toLowerCase()))
          return false;
      }
      return true;
    });
  }, [workflows, search, status, trigger]);

  const stats = useMemo(() => {
    const active = workflows.filter((w) => w.status === "Active").length;
    const drafts = workflows.filter((w) => w.status === "Draft").length;
    const runs = workflows.reduce((s, w) => s + (w.runCount || 0), 0);
    return [
      { label: "Total workflows", value: String(workflows.length), footer: `${active} active` },
      { label: "Active", value: String(active), footer: "Listening for triggers" },
      { label: "Total runs", value: runs.toLocaleString("en-US"), footer: "Across all workflows" },
      { label: "Drafts", value: String(drafts), footer: "Not yet activated" },
    ];
  }, [workflows]);

  const persistCreate = (workflow, success) =>
    settle(createWorkflow(workflow), {
      success,
      error: `Couldn't create "${workflow.name}". Try again.`,
      undo: () => setWorkflows((prev) => prev.filter((w) => w.id !== workflow.id)),
      onSaved: (saved) => setWorkflows((prev) => prev.map((w) => (w.id === saved.id ? saved : w))),
    });

  const handleCreate = (draft) => {
    const name = draft.name.trim();
    const triggerStep = {
      id: stepId(),
      kind: "trigger",
      type: draft.trigger,
      config: defaultConfig(catalogEntry(draft.trigger)),
      position: { x: 0, y: 0 },
    };
    const workflow = {
      id: newId(),
      name,
      description: "",
      status: "Draft",
      trigger: draft.trigger,
      scope: draft.scope,
      eventId: draft.scope === "event" ? draft.eventId : null,
      steps: [triggerStep],
      graph: {},
      viewMode: "canvas",
      runCount: 0,
      lastRunAt: null,
      createdBy: userId,
      projectId,
    };
    setWorkflows((prev) => [workflow, ...prev]);
    persistCreate(workflow, `"${name}" created as a draft.`);
  };

  const handleUpdate = (updated) => {
    const before = workflows.find((w) => w.id === updated.id);
    setWorkflows((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    return settle(updateWorkflow(updated.id, updated), {
      error: "Couldn't save the workflow. Your edits are still in the builder, so try again.",
      undo: () => setWorkflows((prev) => prev.map((w) => (w === updated ? before : w))),
    });
  };

  const handleToggleStatus = (workflow) => {
    const next = workflow.status === "Active" ? "Paused" : "Active";
    const [problem] = next === "Active" ? workflowProblems(workflow) : [];
    if (problem) {
      toast.error(`"${workflow.name}" can't be activated yet. ${problem}`);
      return;
    }
    setWorkflows((prev) =>
      prev.map((w) => (w.id === workflow.id ? { ...w, status: next } : w)),
    );
    settle(updateWorkflow(workflow.id, { status: next }), {
      success: next === "Active" ? `"${workflow.name}" activated.` : `"${workflow.name}" paused.`,
      error:
        next === "Active"
          ? `Couldn't activate "${workflow.name}". Try again.`
          : `Couldn't pause "${workflow.name}". It is still running, so try again.`,
      undo: () =>
        setWorkflows((prev) =>
          prev.map((w) => (w.id === workflow.id ? { ...w, status: workflow.status } : w)),
        ),
    });
  };

  const handleDelete = (workflow) => {
    setDeleteTarget(null);
    const index = workflows.findIndex((w) => w.id === workflow.id);
    setWorkflows((prev) => prev.filter((w) => w.id !== workflow.id));
    settle(softDeleteWorkflow(workflow.id), {
      success: `Deleted "${workflow.name}".`,
      error: `Couldn't delete "${workflow.name}". Try again.`,
      undo: () => setWorkflows((prev) => putBack(prev, workflow, index)),
    });
  };

  const handleDuplicate = (workflow) => {
    const copy = {
      ...workflow,
      id: newId(),
      name: `${workflow.name} (copy)`,
      status: "Draft",
      runCount: 0,
      lastRunAt: null,
      createdBy: userId,
      projectId,
    };
    setWorkflows((prev) => [copy, ...prev]);
    persistCreate(copy, `Duplicated "${workflow.name}".`);
  };

  const columns = [
    {
      key: "name",
      header: "Workflow",
      render: (w) => {
        const t = catalogEntry(w.trigger);
        const stepCount = Math.max(0, (w.steps?.length || 1) - 1);
        return (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground">{w.name}</span>
            <span className="text-xs text-text-secondary">
              When {t?.label || "—"} · {stepCount} step{stepCount === 1 ? "" : "s"}
            </span>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (w) => <StatusPill status={w.status} map={WORKFLOW_STATUS_MAP} />,
    },
    {
      key: "scope",
      header: "Scope",
      render: (w) => (
        <Badge variant={SCOPE_MAP[w.scope]?.variant || "neutral"}>
          {w.scope === "event"
            ? eventName(w.eventId) || "Event"
            : SCOPE_MAP[w.scope]?.label || "Workspace"}
        </Badge>
      ),
    },
    {
      key: "runs",
      header: "Runs",
      align: "right",
      className: "text-right tabular-nums text-text-secondary",
      render: (w) => (w.runCount || 0).toLocaleString("en-US"),
    },
    {
      key: "lastRun",
      header: "Last run",
      className: "text-text-secondary",
      render: (w) => formatRelativeDate(w.lastRunAt),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (w) => (
        <ActionMenu
          label="Workflow actions"
          items={[
            { icon: Pencil, label: "Edit", onSelect: () => openWorkflow(w.id) },
            {
              icon: w.status === "Active" ? Pause : Play,
              label: w.status === "Active" ? "Pause" : "Activate",
              onSelect: () => handleToggleStatus(w),
            },
            { icon: Copy, label: "Duplicate", onSelect: () => handleDuplicate(w) },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: () => setDeleteTarget(w),
            },
          ]}
        />
      ),
    },
  ];

  if (selected) {
    return (
      <WorkflowBuilderScreen
        workflow={selected}
        events={events}
        onBack={closeWorkflow}
        onUpdate={handleUpdate}
        onDelete={(w) => {
          handleDelete(w);
          closeWorkflow();
        }}
      />
    );
  }

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Workflows"
        description="When something happens, like an order or a check-in, do the next things by itself. Workflows run within a minute or two."
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> Create workflow
          </Button>
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex items-center gap-2">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={trigger}
            onValueChange={setTrigger}
            options={TRIGGER_FILTER_OPTIONS}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search workflows…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your workflows" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading workflows" />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(w) => w.id}
          onRowClick={(w) => openWorkflow(w.id)}
          empty={
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={WorkflowIcon}
                title={
                  workflows.length
                    ? "No workflows match your filters"
                    : "No workflows yet"
                }
                description={
                  workflows.length
                    ? "Try clearing the search or filters, or create a new workflow."
                    : "Create your first automation — e.g. send a VIP a welcome email the moment they buy a ticket."
                }
                action={
                  <Button
                    className="bg-primary text-primary-foreground hover:bg-primary/90"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="h-4 w-4" /> Create workflow
                  </Button>
                }
              />
            </div>
          }
        />
      )}

      <CreateWorkflowDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={handleCreate}
        events={events}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete workflow</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>
              ? This action can&apos;t be undone.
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
    </MainScreenWrapper>
  );
}

export default AllWorkflowsScreen;
