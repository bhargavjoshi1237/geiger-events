"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Copy, Link2Off, Loader2, Mail, Pause, Play, Plus, Trash2, Users } from "lucide-react";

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
import { LoadingArea } from "@/components/internal/workspace/workspace_states";
import { linkAction } from "@/components/internal/screens/conference/personal_link";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { sumText } from "@/lib/conference/affiliate_money";
import { listLinks } from "@/lib/supabase/conference_links";
import {
  createAffiliate,
  listAffiliates,
  listBalances,
  softDeleteAffiliate,
  updateAffiliate,
} from "../lib/affiliates";
import {
  AFFILIATE_STATUS_FILTER_OPTIONS,
  AFFILIATE_STATUS_MAP,
  formatDate,
  slugify,
} from "../lib/constants";

// Everyone who can earn commission. Each person has their own page, opened by a personal link; events are joined under Programs.
// Everything that counts, less what refunds took back after it was paid.
const earnedOf = (b) => b.pending + b.approved + b.paid - b.owedBack;
const EMPTY_DRAFT = { name: "", email: "", slug: "", notes: "" };

const pageState = (l) => (!l ? "Not sent" : l.revoked_at ? "Switched off" : l.opened_at ? `Opened ${formatDate(l.opened_at)}` : l.sent_at ? `Emailed ${formatDate(l.sent_at)}` : "Link copied");

export function AffiliatesRosterScreen() {
  const { projectId } = useProject();
  const [rows, setRows] = useState([]);
  const [balances, setBalances] = useState([]);
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const { confirm, dialog } = useConfirm();

  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    Promise.all([listAffiliates(projectId), listBalances(projectId), listLinks(projectId, "affiliate")]).then(([affiliates, money, sent]) => {
      if (!alive) return;
      setRows(affiliates ?? []);
      setBalances(money ?? []);
      setLinks(sent ?? []);
      setLoadFailed(!affiliates || !money);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.slug.toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.status === "active").length;
    return [
      { label: "Affiliates", value: String(rows.length) },
      { label: "Active", value: String(active) },
      { label: "Lifetime earned", value: sumText(balances, earnedOf) },
      { label: "Awaiting approval", value: sumText(balances, (b) => b.pending) },
    ];
  }, [rows, balances]);

  const handleInvite = async () => {
    const name = draft.name.trim();
    const email = draft.email.trim();
    if (!name) return flagField("Name", "Give the affiliate a name.");
    if (!email || !email.includes("@")) {
      return toast.error("A valid email is required to send the invite.");
    }
    if (rows.some((r) => r.email.toLowerCase() === email.toLowerCase())) {
      return toast.error("That email is already an affiliate on this project.");
    }

    const optimistic = {
      id: crypto.randomUUID(),
      name,
      email: email.toLowerCase(),
      slug: draft.slug.trim() || slugify(name),
      notes: draft.notes.trim(),
      status: "invited",
      invitedAt: new Date().toISOString(),
      payoutDetails: {},
    };

    setSaving(true);
    setRows((prev) => [optimistic, ...prev]);
    const created = await createAffiliate(projectId, optimistic);
    setSaving(false);

    if (created) {
      setRows((prev) => prev.map((r) => (r.id === optimistic.id ? created : r)));
      setDraft(EMPTY_DRAFT);
      setInviteOpen(false);
      if (await linkAction("affiliate", created.id, "send")) refreshLinks();
    } else {
      setRows((prev) => prev.filter((r) => r.id !== optimistic.id));
      toast.error("Couldn't invite that affiliate.");
    }
  };

  const refreshLinks = () => listLinks(projectId, "affiliate").then((sent) => sent && setLinks(sent));
  const link = (row, action) => async () => {
    if (action === "revoke" && !(await confirm({ title: `Switch off ${row.name}'s page?`, description: "Their personal link stops opening. Their tracked links keep working; pause the affiliate to stop those too.", action: "Switch off" }))) return;
    if (await linkAction("affiliate", row.id, action)) refreshLinks();
  };

  const handleStatus = async (row, status) => {
    const previous = row.status;
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, status } : r)),
    );
    const saved = await updateAffiliate(row.id, { status });
    if (saved) {
      toast.success(status === "suspended" ? "Paused. Their links stop earning from now on." : "Active again.");
    } else {
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: previous } : r)),
      );
      toast.error("Couldn't update that affiliate.");
    }
  };

  const handleDelete = async (row) => {
    const owed = balances.filter((b) => b.affiliateId === row.id && b.approved + b.pending > 0);
    if (!(await confirm({ title: `Remove ${row.name}?`, description: `Their links stop earning and their page closes.${owed.length ? ` You still owe them ${sumText(owed, (b) => b.approved + b.pending)}; pay that first, because it can't be paid out after this.` : ""}`, action: "Remove", destructive: true }))) return;
    const snapshot = rows;
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    const ok = await softDeleteAffiliate(row.id);
    if (ok) toast.success(`Removed ${row.name}`);
    else {
      setRows(snapshot);
      toast.error("Couldn't remove that affiliate.");
    }
  };

  const columns = [
    {
      key: "name",
      header: "Affiliate",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{row.name}</p>
          <p className="truncate text-xs text-text-secondary">{row.email}</p>
        </div>
      ),
    },
    {
      key: "slug",
      header: "Link token",
      render: (row) => (
        <code className="rounded bg-surface-card px-1.5 py-0.5 text-xs text-text-secondary">
          ?ref={row.slug}
        </code>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <StatusPill status={row.status} map={AFFILIATE_STATUS_MAP} />
      ),
    },
    { key: "earned", header: "Earned", align: "right", render: (row) => <span className="tabular-nums text-foreground">{sumText(balances.filter((b) => b.affiliateId === row.id), earnedOf)}</span> },
    { key: "pending", header: "To approve", align: "right", render: (row) => <span className="tabular-nums text-text-secondary">{sumText(balances.filter((b) => b.affiliateId === row.id), (b) => b.pending)}</span> },
    { key: "page", header: "Their page", render: (row) => <span className="text-text-secondary">{pageState(links.find((l) => l.subject_id === row.id))}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (row) => (
        <ActionMenu
          label={`Actions for ${row.name}`}
          items={[
            ...(row.status === "suspended" ? [] : [{ icon: Mail, label: links.some((l) => l.subject_id === row.id && l.sent_at) ? "Email their page again" : "Email their page", onSelect: link(row, "send") }]),
            { icon: Copy, label: "Copy the link to their page", onSelect: link(row, "copy") },
            ...(links.some((l) => l.subject_id === row.id && !l.revoked_at) ? [{ icon: Link2Off, label: "Switch off their page…", onSelect: link(row, "revoke") }] : []),
            { separator: true },
            row.status === "suspended"
              ? { icon: Play, label: "Reactivate", onSelect: () => handleStatus(row, "active") }
              : {
                  icon: Pause,
                  label: "Pause affiliate",
                  onSelect: () => handleStatus(row, "suspended"),
                },
            { separator: true },
            {
              icon: Trash2,
              label: "Remove",
              variant: "destructive",
              onSelect: () => handleDelete(row),
            },
          ]}
        />
      ),
    },
  ];

  const inviteButton = (
    <Button
      className="bg-primary text-primary-foreground hover:bg-primary/90"
      onClick={() => setInviteOpen(true)}
    >
      <Plus className="mr-2 h-4 w-4" />
      Invite affiliate
    </Button>
  );

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Affiliates"
        description="People who earn commission on tickets sold through their link. Each has their own page with their links, sales and payouts, opened from an email without signing in."
        actions={inviteButton}
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <FilterDropdown
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={AFFILIATE_STATUS_FILTER_OPTIONS}
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search affiliates"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your affiliates" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(row) => row.id}
          empty={
            rows.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No affiliates yet"
                description="Invite someone to start earning commission on your ticket sales."
                action={inviteButton}
              />
            ) : (
              <EmptyState
                icon={Users}
                title="No matching affiliates"
                description="No affiliate matches the current search and filter."
                action={
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            )
          }
        />
      )}

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite an affiliate</DialogTitle>
            <DialogDescription>
              They get an email with a link to their own page. Add them to an
              event under Programs so they have something to share.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <Field label="Name">
              <Input
                value={draft.name}
                onChange={(e) => set("name")(e.target.value)}
                placeholder="Jamie Rivers"
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={draft.email}
                onChange={(e) => set("email")(e.target.value)}
                placeholder="jamie@example.com"
              />
            </Field>
            <Field
              label="Link token"
              hint="Used in their tracked links. Left blank, it's built from their name."
            >
              <Input
                value={draft.slug}
                onChange={(e) => set("slug")(slugify(e.target.value))}
                placeholder={slugify(draft.name) || "jamie-rivers"}
              />
            </Field>
            <Field label="Notes" hint="Internal only — the affiliate never sees this.">
              <Textarea
                value={draft.notes}
                onChange={(e) => set("notes")(e.target.value)}
                rows={3}
              />
            </Field>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={saving}
              onClick={handleInvite}
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Send invite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </MainScreenWrapper>
  );
}

export default AffiliatesRosterScreen;
