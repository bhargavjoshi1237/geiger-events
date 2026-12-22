"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Copy, Info, Megaphone, Pencil, Plus, Trash2, Users } from "lucide-react";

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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { getUser } from "@/lib/supabase/user";
import {
  listCampaigns,
  createCampaign,
  updateCampaign,
  softDeleteCampaign,
  listAssets,
} from "@/lib/supabase/campaigns";
import { listSegments, isSegmentMember } from "@/lib/supabase/segments";
import { listContacts, listGuests } from "@/lib/supabase/contacts";
import { putBack, settle } from "@/lib/settle";
import {
  CAMPAIGN_STATUS_MAP,
  CHANNEL_FILTER_OPTIONS,
  CHANNEL_MAP,
  CHANNEL_OPTIONS,
  STATUS_FILTER_OPTIONS,
  TYPE_MAP,
  TYPE_OPTIONS,
  defaultAb,
  defaultContent,
  defaultMetrics,
  formatDateTime,
} from "./constants";
import { CampaignEditor } from "./campaign_editor";

import { LogoLoading } from "@geiger/ui";
function CreateCampaignDialog({ open, onOpenChange, preset, onCreate }) {
  const [name, setName] = useState("");
  const [channel, setChannel] = useState(preset?.channel || "email");
  const [type, setType] = useState(preset?.type || "newsletter");

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setName("");
      setChannel(preset?.channel || "email");
      setType(preset?.type || "newsletter");
    }
  }

  const submit = () => {
    if (!name.trim()) {
      flagField("Name", "Give the campaign a name.");
      return;
    }
    onCreate(name.trim(), channel, type);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-background">
        <DialogHeader>
          <DialogTitle>New campaign</DialogTitle>
          <DialogDescription>
            Name it and pick a channel — you&apos;ll write the content and set the
            audience on the next screen.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Name" htmlFor="camp-name">
            <Input
              id="camp-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                submit();
              }}
              placeholder="e.g. June newsletter"
              autoFocus
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Channel">
              <Select value={channel} onValueChange={setChannel} disabled={preset?.lockChannel}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNEL_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Type">
              <Select value={type} onValueChange={setType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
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
            onClick={submit}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function scheduleLine(c) {
  if (c.status === "sent") return c.sentAt ? `Sent ${formatDateTime(c.sentAt)}` : "Sent";
  if (c.status === "scheduled" && c.scheduledAt)
    return `Scheduled for ${formatDateTime(c.scheduledAt)}`;
  return "Not scheduled";
}

function ChannelBadge({ channel }) {
  const ch = CHANNEL_MAP[channel] || CHANNEL_MAP.email;
  const Icon = ch.icon;
  return (
    <Badge variant={ch.variant}>
      <Icon className="h-3 w-3" /> {ch.label}
    </Badge>
  );
}

export function CampaignsScreen({ preset }) {
  const { projectId } = useProject();
  const [campaigns, setCampaigns] = useState([]);
  const [segments, setSegments] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [ctx, setCtx] = useState({ attendingEmails: new Set(), eventsByEmail: new Map() });
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [userId, setUserId] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listCampaigns(projectId),
      listSegments(projectId),
      listContacts(projectId),
      listGuests(projectId),
      listAssets(projectId, "template"),
    ]).then(([camps, segs, cs, guests, tpls]) => {
      if (!alive) return;
      setCampaigns(camps ?? []);
      setSegments(segs ?? []);
      setContacts(cs ?? []);
      setTemplates(tpls ?? []);
      const emails = new Set();
      const byEmail = new Map();
      for (const g of guests ?? []) {
        const key = String(g.email || "").toLowerCase();
        if (!key) continue;
        emails.add(key);
        byEmail.set(key, g.eventIds || []);
      }
      setCtx({ attendingEmails: emails, eventsByEmail: byEmail });
      setLoadFailed(Boolean(projectId) && !camps);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const segmentById = useMemo(
    () => Object.fromEntries(segments.map((s) => [s.id, s])),
    [segments],
  );

  const estimateRecipients = useCallback(
    (segmentId) => {
      if (!segmentId) return contacts.length;
      const seg = segmentById[segmentId];
      if (!seg) return 0;
      return contacts.filter((c) => isSegmentMember(seg, c, ctx)).length;
    },
    [contacts, segmentById, ctx],
  );

  const segmentName = (segmentId) =>
    segmentId ? segmentById[segmentId]?.name || "Segment" : "All contacts";

  const presetList = useMemo(() => {
    let rows = campaigns;
    if (preset?.channel) rows = rows.filter((c) => c.channel === preset.channel);
    if (preset?.type) rows = rows.filter((c) => c.type === preset.type);
    if (preset?.abOnly) rows = rows.filter((c) => c.ab?.enabled);
    if (preset?.scheduledOnly) {
      rows = rows
        .filter((c) => c.status === "scheduled" && c.scheduledAt)
        .sort((a, b) => (a.scheduledAt < b.scheduledAt ? -1 : 1));
    }
    return rows;
  }, [campaigns, preset]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presetList.filter((c) => {
      if (q && !(c.name || "").toLowerCase().includes(q)) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (channelFilter !== "all" && c.channel !== channelFilter) return false;
      return true;
    });
  }, [presetList, search, statusFilter, channelFilter]);

  const stats = useMemo(() => {
    const scheduled = presetList.filter((c) => c.status === "scheduled").length;
    const sent = presetList.filter((c) => c.status === "sent");
    const reached = sent.reduce((s, c) => s + (Number(c.metrics?.recipients) || 0), 0);
    return [
      { label: "Campaigns", value: presetList.length.toLocaleString("en-US") },
      { label: "Scheduled", value: scheduled.toLocaleString("en-US") },
      { label: "Sent", value: sent.length.toLocaleString("en-US") },
      { label: "Recipients reached", value: reached.toLocaleString("en-US") },
    ];
  }, [presetList]);

  const pager = usePagination(filtered, {
    resetKey: `${preset?.title || ""}|${search}|${statusFilter}|${channelFilter}`,
  });

  const handleCreate = (name, channel, type) => {
    const campaign = {
      id: crypto.randomUUID(),
      projectId,
      name,
      channel,
      type,
      status: "draft",
      segmentId: null,
      eventId: null,
      scheduledAt: null,
      sentAt: null,
      content: defaultContent(channel),
      ab: defaultAb(),
      metrics: defaultMetrics(),
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    setCampaigns((prev) => [campaign, ...prev]);
    setOpenId(campaign.id);
    settle(createCampaign(campaign), {
      error: "Couldn't create the campaign. Try again.",
      undo: () => {
        setCampaigns((prev) => prev.filter((c) => c.id !== campaign.id));
        setOpenId((id) => (id === campaign.id ? null : id));
      },
      onSaved: (saved) => setCampaigns((prev) => prev.map((c) => (c.id === saved.id ? saved : c))),
    });
  };

  const handleSave = async (id, patch) => {
    const before = campaigns.find((c) => c.id === id);
    setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    return settle(updateCampaign(id, patch), {
      success: "Campaign saved.",
      error: "Couldn't save the campaign. Your edits are still here, so try again.",
      undo: () => setCampaigns((prev) => prev.map((c) => (c.id === id ? before : c))),
    });
  };

  const handleDuplicate = (c) => {
    const copy = {
      ...c,
      id: crypto.randomUUID(),
      name: `${c.name} (copy)`,
      status: "draft",
      scheduledAt: null,
      sentAt: null,
      metrics: defaultMetrics(),
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    setCampaigns((prev) => [copy, ...prev]);
    settle(createCampaign(copy), {
      success: "Campaign duplicated.",
      error: "Couldn't duplicate the campaign. Try again.",
      undo: () => setCampaigns((prev) => prev.filter((x) => x.id !== copy.id)),
      onSaved: (saved) => setCampaigns((prev) => prev.map((x) => (x.id === saved.id ? saved : x))),
    });
  };

  const handleDelete = (c) => {
    setDeleteTarget(null);
    const index = campaigns.findIndex((x) => x.id === c.id);
    setCampaigns((prev) => prev.filter((x) => x.id !== c.id));
    settle(softDeleteCampaign(c.id), {
      success: `Deleted "${c.name}".`,
      error: `Couldn't delete "${c.name}". Try again.`,
      undo: () => setCampaigns((prev) => putBack(prev, c, index)),
    });
  };

  const openCampaign = campaigns.find((c) => c.id === openId) || null;
  if (openCampaign) {
    return (
      <CampaignEditor
        campaign={openCampaign}
        segments={segments}
        templates={templates}
        estimateRecipients={estimateRecipients}
        onBack={() => setOpenId(null)}
        onSave={handleSave}
      />
    );
  }

  const title = preset?.title || "Campaigns";
  const description =
    preset?.description ||
    "Reach your audience across email, SMS, WhatsApp, and push — compose, segment, schedule, and track every send.";
  const filtersActive = search || statusFilter !== "all" || channelFilter !== "all";

  const columns = [
    {
      key: "name",
      header: "Name",
      render: (c) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
            {React.createElement(CHANNEL_MAP[c.channel]?.icon || CHANNEL_MAP.email.icon, {
              className: "h-4 w-4",
            })}
          </div>
          <div className="min-w-0">
            <span className="block truncate font-medium text-foreground">{c.name}</span>
            <span className="text-xs text-text-secondary">
              {TYPE_MAP[c.type]?.label || c.type}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "channel",
      header: "Channel",
      render: (c) => <ChannelBadge channel={c.channel} />,
    },
    {
      key: "status",
      header: "Status",
      render: (c) => <StatusPill status={c.status} map={CAMPAIGN_STATUS_MAP} />,
    },
    {
      key: "audience",
      header: "Audience",
      render: (c) => {
        const recipients =
          c.status === "sent"
            ? Number(c.metrics?.recipients) || estimateRecipients(c.segmentId)
            : estimateRecipients(c.segmentId);
        return (
          <div className="text-sm">
            <p className="inline-flex items-center gap-1 text-foreground">
              <Users className="h-3 w-3 text-text-tertiary" /> {segmentName(c.segmentId)}
            </p>
            <p className="tabular-nums text-xs text-text-secondary">
              {recipients.toLocaleString("en-US")} recipients
            </p>
          </div>
        );
      },
    },
    {
      key: "schedule",
      header: "Schedule",
      render: (c) => (
        <span className="inline-flex items-center gap-1 text-sm text-text-secondary">
          <CalendarClock className="h-3 w-3" /> {scheduleLine(c)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (c) => (
        <ActionMenu
          label="Campaign actions"
          items={[
            { icon: Pencil, label: "Edit", onSelect: () => setOpenId(c.id) },
            { icon: Copy, label: "Duplicate", onSelect: () => handleDuplicate(c) },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: () => setDeleteTarget(c),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title={title}
        description={description}
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> New campaign
          </Button>
        }
      />

      {preset?.banner ? (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
          <p className="text-sm text-text-secondary">{preset.banner}</p>
        </div>
      ) : null}

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex items-center gap-2">
          {!preset?.lockChannel ? (
            <FilterDropdown
              value={channelFilter}
              onValueChange={setChannelFilter}
              options={CHANNEL_FILTER_OPTIONS}
              height="h-9"
            />
          ) : null}
          <FilterDropdown
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={STATUS_FILTER_OPTIONS}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search campaigns…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your campaigns" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading campaigns" />
        </div>
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(c) => c.id}
            onRowClick={(c) => setOpenId(c.id)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={Megaphone}
                  title={
                    filtersActive
                      ? "No matches"
                      : presetList.length
                        ? "No matches"
                        : "No campaigns yet"
                  }
                  description={
                    filtersActive
                      ? "Try a different search or filter."
                      : "Create your first campaign — pick a channel, choose an audience, and schedule the send."
                  }
                  action={
                    filtersActive ? (
                      <Button
                        variant="outline"
                        className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                        onClick={() => {
                          setSearch("");
                          setStatusFilter("all");
                          setChannelFilter("all");
                        }}
                      >
                        Clear filters
                      </Button>
                    ) : (
                      <Button
                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={() => setCreateOpen(true)}
                      >
                        <Plus className="h-4 w-4" /> New campaign
                      </Button>
                    )
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="campaigns" />
        </div>
      )}

      <CreateCampaignDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        preset={preset}
        onCreate={handleCreate}
      />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete campaign</DialogTitle>
            <DialogDescription>
              Delete{" "}
              <span className="font-medium text-foreground">{deleteTarget?.name}</span>? This
              can&apos;t be undone.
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

export default CampaignsScreen;
