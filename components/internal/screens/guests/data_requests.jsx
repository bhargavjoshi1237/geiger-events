"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Eraser, FileSearch, ShieldAlert, Trash2 } from "lucide-react";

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
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { cn } from "@/lib/utils";
import { useProject } from "@/context/project-context";
import { useRbac } from "@/context/rbac-context";
import { listContacts } from "@/lib/supabase/contacts";
import {
  listDataRequests,
  createDataRequest,
  updateDataRequest,
  softDeleteDataRequest,
} from "@/lib/supabase/data_requests";
import { getUser } from "@/lib/supabase/user";
import { putBack, settle } from "@/lib/settle";
import {
  DATA_REQUEST_STATUS_FILTER_OPTIONS,
  DATA_REQUEST_STATUS_MAP,
  DATA_REQUEST_STATUS_VALUES,
  DATA_REQUEST_TYPE_MAP,
  DATA_REQUEST_TYPE_VALUES,
  formatDateTime,
} from "./constants";

import { LogoLoading } from "@geiger/ui";
import { DataRequestDialog } from "./data_request_dialog";

// "Completed" is only offered once it can be true: erasing completes an erasure, and an export needs its download.
const statusChoices = (r) =>
  r.erasedAt ? [] : DATA_REQUEST_STATUS_VALUES.filter((s) => s !== r.status && (s !== "Completed" || r.type === "Rectification" || (r.type === "Export" && r.exportedAt)));

const isOverdue = (r) =>
  r.status !== "Completed" &&
  r.status !== "Rejected" &&
  r.dueAt &&
  new Date(r.dueAt) < new Date();

export function DataRequestsScreen() {
  const [requests, setRequests] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [openId, setOpenId] = useState(null);
  const { can } = useRbac();
  const [userId, setUserId] = useState(null);
  const { projectId } = useProject();

  useEffect(() => {
    let alive = true;
    Promise.all([listDataRequests(projectId), listContacts(projectId)]).then(
      ([rs, cs]) => {
        if (!alive) return;
        setRequests(rs ?? []);
        setContacts(cs ?? []);
        setLoadFailed(Boolean(projectId) && !rs);
        setLoading(false);
      },
    );
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (q && !`${r.email}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [requests, search, statusFilter]);

  const stats = useMemo(() => {
    const open = requests.filter(
      (r) => r.status === "New" || r.status === "In Progress",
    ).length;
    const overdue = requests.filter(isOverdue).length;
    const completed = requests.filter((r) => r.status === "Completed").length;
    return [
      { label: "Open", value: open.toLocaleString("en-US") },
      { label: "Overdue", value: overdue.toLocaleString("en-US") },
      { label: "Completed", value: completed.toLocaleString("en-US") },
    ];
  }, [requests]);

  const filtersActive = statusFilter !== "all" || Boolean(search.trim());

  const handleCreate = ({ email, type, note }) => {
    const linked = contacts.find(
      (c) => c.email.toLowerCase() === email.trim().toLowerCase(),
    );
    const req = {
      id: crypto.randomUUID(),
      projectId,
      contactId: linked?.id || null,
      email: email.trim(),
      type,
      status: "New",
      note,
      dueAt: new Date(Date.now() + 30 * 864e5).toISOString(),
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    setRequests((prev) => [req, ...prev]);
    settle(createDataRequest(req), {
      success: "Request logged.",
      error: `Couldn't log the request for ${req.email}. Try again.`,
      undo: () => setRequests((prev) => prev.filter((r) => r.id !== req.id)),
      onSaved: (saved) => setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r))),
    });
  };

  const handleStatus = (req, status) => {
    const patch = {
      status,
      resolvedAt:
        status === "Completed" || status === "Rejected"
          ? new Date().toISOString()
          : null,
    };
    setRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, ...patch } : r)),
    );
    settle(updateDataRequest(req.id, patch), {
      success: `Marked ${status}.`,
      error: `Couldn't mark the request ${status.toLowerCase()}. Try again.`,
      undo: () => setRequests((prev) => prev.map((r) => (r.id === req.id ? req : r))),
    });
  };

  const handleDelete = (req) => {
    const index = requests.findIndex((r) => r.id === req.id);
    setRequests((prev) => prev.filter((r) => r.id !== req.id));
    settle(softDeleteDataRequest(req.id), {
      success: "Request removed.",
      error: "Couldn't remove the request. Try again.",
      undo: () => setRequests((prev) => putBack(prev, req, index)),
    });
  };

  const columns = [
    {
      key: "requester",
      header: "Requester",
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">
            {r.email || "—"}
          </p>
          <p className="text-xs text-text-secondary">
            {r.erasedAt ? `Erased ${formatDateTime(r.erasedAt)}` : r.exportedAt ? `Downloaded ${formatDateTime(r.exportedAt)}` : r.contactId ? "Linked contact" : "No contact record"}
          </p>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (r) => (
        <Badge variant={DATA_REQUEST_TYPE_MAP[r.type]?.variant || "neutral"}>
          {DATA_REQUEST_TYPE_MAP[r.type]?.label || r.type}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusPill status={r.status} map={DATA_REQUEST_STATUS_MAP} />,
    },
    {
      key: "due",
      header: "Due",
      render: (r) => (
        <span
          className={cn(
            "text-sm",
            isOverdue(r) ? "font-medium text-red-600 dark:text-red-400" : "text-text-secondary",
          )}
        >
          {formatDateTime(r.dueAt)}
          {isOverdue(r) ? " · overdue" : ""}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <ActionMenu
          label="Request actions"
          items={[
            ...(r.erasedAt || r.status === "Rejected"
              ? []
              : [
                  r.type === "Erasure"
                    ? { icon: Eraser, label: "Erase their data", onSelect: () => setOpenId(r.id) }
                    : { icon: FileSearch, label: "See their data", onSelect: () => setOpenId(r.id) },
                  { separator: true },
                ]),
            ...statusChoices(r).map((s) => ({
              key: s,
              label: `Mark ${s}`,
              onSelect: () => handleStatus(r, s),
            })),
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

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Data Requests"
        description="When someone asks for their data, download or erase everything this project holds about their email address. Each request is due in 30 days."
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setCreateOpen(true)}
          >
            <ShieldAlert className="h-4 w-4" /> New request
          </Button>
        }
      />

      <StatsBar stats={stats} columns={3} />

      <Toolbar>
        <FilterDropdown
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={DATA_REQUEST_STATUS_FILTER_OPTIONS}
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by email…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your data requests" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading requests" />
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={ShieldAlert}
              title={filtersActive ? "No requests match" : "No data requests"}
              description={
                filtersActive
                  ? "Try a different status or search."
                  : "Log a request when a guest asks to see, correct or erase their data."
              }
              action={
                filtersActive ? null : (
                  <Button
                    className="bg-primary text-primary-foreground hover:bg-primary/90"
                    onClick={() => setCreateOpen(true)}
                  >
                    <ShieldAlert className="h-4 w-4" /> New request
                  </Button>
                )
              }
            />
          }
        />
      )}

      {openId && requests.some((r) => r.id === openId) ? (
        <DataRequestDialog request={requests.find((r) => r.id === openId)} canErase={can("events.settings.manage")} onClose={() => setOpenId(null)} onChanged={retryLoad} />
      ) : null}

      <NewRequestDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={handleCreate}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete request</DialogTitle>
            <DialogDescription>
              Remove this data request? Keep a record if you need an audit trail.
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

function NewRequestDialog({ open, onOpenChange, onCreate }) {
  const [email, setEmail] = useState("");
  const [type, setType] = useState("Export");
  const [note, setNote] = useState("");

  const reset = () => {
    setEmail("");
    setType("Export");
    setNote("");
  };

  const submit = () => {
    if (!email.trim()) {
      flagField("Requester email", "Enter the requester's email.");
      return;
    }
    onCreate({ email, type, note });
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="max-w-md bg-background">
        <DialogHeader>
          <DialogTitle>New data request</DialogTitle>
          <DialogDescription>
            Use the email address the person booked with. Check that they own it before you send or erase anything.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Requester email" htmlFor="dr-email">
            <Input
              id="dr-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="person@example.com"
            />
          </Field>
          <Field label="Type">
            <Select value={type} onValueChange={setType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DATA_REQUEST_TYPE_VALUES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Note" hint="Optional context for your team">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything worth recording…"
              rows={2}
            />
          </Field>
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
            onClick={submit}
          >
            Log request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default DataRequestsScreen;
