"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Contact, Copy, Link2Off, Loader2, Mail, RefreshCw, UserPlus } from "lucide-react";

import { ActionMenu, Button } from "@geiger/ui";
import { DataTable, EmptyState, LoadError, ScreenHeader, SearchInput, StatsBar, StatusPill, Toolbar, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { LoadingArea } from "@/components/internal/workspace/workspace_states";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { speakerProgress } from "@/lib/conference/speaker";
import { callJson } from "@/lib/messaging/post_json";
import { conferenceApi } from "@/lib/supabase/conference";
import { listLinks, listProjectFiles } from "@/lib/supabase/conference_links";
import { linkAction, linkSentence } from "./personal_link";

const STATES = {
  "Not sent": { label: "Not sent", dotClass: "bg-[#737373]" },
  Sent: { label: "Sent", dotClass: "bg-sky-400" },
  "In progress": { label: "In progress", dotClass: "bg-sky-400" },
  Overdue: { label: "Overdue", dotClass: "bg-red-400" },
  Declined: { label: "Can't make it", dotClass: "bg-[#525252]" },
  "Link off": { label: "Link off", dotClass: "bg-[#525252]" },
  Done: { label: "Done", dotClass: "bg-emerald-400" },
};
const FILTERS = [{ value: "all", label: "All speakers" }, ...Object.entries(STATES).map(([value, s]) => ({ value, label: s.label }))];
const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";
const localDay = () => new Date().toLocaleDateString("en-CA");

// Every speaker's own page in one list: who has answered, what's missing, and the link to send again.
export function SpeakerPortalScreen() {
  const { projectId } = useProject();
  const [data, setData] = useState(null);
  const [, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    const [speakers, links, files, old] = await Promise.all([conferenceApi.list(projectId, "speaker"), listLinks(projectId, "speaker"), listProjectFiles(projectId), conferenceApi.list(projectId, "portal_invite")]);
    return { failed: !speakers, speakers: speakers || [], links: links || [], files: files || [], old: old || [] };
  }, [projectId]);
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    load().then((next) => {
      if (!alive) return;
      setData(next);
      setLoadFailed(next.failed);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, load, setLoadFailed]);
  const refresh = async () => setData(await load());

  const rows = useMemo(() => {
    const today = localDay();
    return (data?.speakers || []).map((record) => {
      const link = data.links.find((l) => l.subject_id === record.id);
      return { record, link, ...speakerProgress({ record, link, files: data.files.filter((f) => f.record_id === record.id), today }) };
    });
  }, [data]);
  const shown = rows.filter((r) => (filter === "all" || r.state === filter) && `${r.record.name} ${r.record.config?.email || ""} ${r.record.config?.company || ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const waiting = rows.filter((r) => r.record.config?.email && (r.state === "Not sent"));
  // Older versions kept invites apart from speakers. Anyone not yet a speaker can be brought over.
  const known = new Set((data?.speakers || []).map((s) => String(s.config?.email || s.name).trim().toLowerCase()));
  const old = (data?.old || []).filter((o) => !known.has(String(o.config?.email || o.name).trim().toLowerCase()));

  const act = async (row, action) => {
    if (action === "replace" && !(await confirm({ title: `Replace the link for ${row.record.name}?`, description: "The link they have now stops working.", action: "Replace" }))) return;
    if (action === "revoke" && !(await confirm({ title: `Switch off the page for ${row.record.name}?`, description: "It won't open any more. What they saved stays.", action: "Switch off" }))) return;
    setBusy(row.record.id);
    await linkAction("speaker", row.record.id, action);
    await refresh();
    setBusy("");
  };
  const sendAll = async () => {
    if (!(await confirm({ title: `Email ${waiting.length} ${waiting.length === 1 ? "speaker" : "speakers"}?`, description: "Each gets a private link to their own page.", action: "Send" }))) return;
    setBusy("all");
    let sent = 0;
    let problem = "";
    for (const row of waiting) {
      const res = await callJson("/api/conference/links", { body: { kind: "speaker", id: row.record.id, action: "send" } });
      if (res.error) problem = res.error;
      else sent += 1;
    }
    await refresh();
    setBusy("");
    if (sent) toast.success(`${sent} sent.`);
    if (problem) toast.error(sent ? `${waiting.length - sent} didn't send. ${problem}` : problem);
  };
  const bringOver = async () => {
    setBusy("old");
    let failed = 0;
    for (const o of old) {
      const made = await conferenceApi.create({ projectId, module: "speaker", name: o.name, status: "Invited", coverUrl: o.coverUrl || "", config: { email: o.config?.email || "", bio: o.config?.bioText || "", deadline: /^\d{4}-\d{2}-\d{2}$/.test(o.config?.deadline || "") ? o.config.deadline : "", topics: [] } });
      if (!made) failed += 1;
    }
    await refresh();
    setBusy("");
    if (failed) toast.error(`${failed} couldn't be added. Try again.`);
    else toast.success("Added as speakers.");
  };

  const columns = [
    { key: "name", header: "Speaker", render: (r) => <div className="min-w-0"><p className="truncate font-medium text-foreground">{r.record.name}</p><p className="truncate text-xs text-text-secondary">{r.record.config?.email || "No email address yet"}</p></div> },
    { key: "state", header: "Status", render: (r) => <StatusPill status={r.state} map={STATES} /> },
    { key: "done", header: "Sent in", render: (r) => <span className="text-text-secondary"><span className="tabular-nums text-foreground">{r.done} of {r.total}</span>{r.done < r.total && r.state !== "Declined" ? <span className="block max-w-56 truncate text-xs">Missing: {r.tasks.filter((t) => !t.done).map((t) => t.label.toLowerCase()).join(", ")}</span> : null}</span> },
    { key: "deadline", header: "Needed by", render: (r) => <span className="text-text-secondary">{r.record.config?.deadline || "–"}</span> },
    { key: "link", header: "Link", render: (r) => <span className="block max-w-64 text-xs text-text-secondary">{linkSentence(r.link)}</span> },
    {
      key: "actions", header: "", align: "right",
      render: (r) => busy === r.record.id ? <Loader2 className="ml-auto h-4 w-4 animate-spin text-text-secondary" /> : (
        <ActionMenu
          label={`Actions for ${r.record.name}`}
          items={[
            ...(r.record.config?.email ? [{ icon: Mail, label: r.link?.sent_at ? "Email the link again" : "Email the link", onSelect: () => act(r, "send") }] : []),
            ...(r.record.config?.email && r.link?.sent_at && r.done < r.total && r.state !== "Declined" ? [{ icon: Mail, label: "Remind them what's missing", onSelect: () => act(r, "remind") }] : []),
            { icon: Copy, label: "Copy link", onSelect: () => act(r, "copy") },
            ...(r.link && !r.link.revoked_at ? [{ separator: true }, { icon: RefreshCw, label: "Replace link", onSelect: () => act(r, "replace") }, { icon: Link2Off, label: "Switch off", onSelect: () => act(r, "revoke") }] : []),
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Speaker Portal"
        description="Each speaker gets a private page to say yes or no and send their bio, photo, slides, stage needs and availability. Add people under Speakers."
        actions={waiting.length ? <Button disabled={Boolean(busy)} onClick={sendAll}>{busy === "all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Email {waiting.length} not sent yet</Button> : null}
      />
      <StatsBar stats={[
        { label: "Speakers", value: String(rows.length) },
        { label: "Confirmed", value: String(rows.filter((r) => r.record.status === "Confirmed").length) },
        { label: "Everything in", value: String(rows.filter((r) => r.state === "Done").length) },
        { label: "Overdue", value: String(rows.filter((r) => r.state === "Overdue").length) },
      ]} />
      {old.length ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
          <p className="text-sm text-text-secondary">{old.length} {old.length === 1 ? "person was" : "people were"} invited here before and {old.length === 1 ? "isn't" : "aren't"} under Speakers yet.</p>
          <Button variant="outline" size="sm" className={outline} disabled={Boolean(busy)} onClick={bringOver}>{busy === "old" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Add them as speakers</Button>
        </div>
      ) : null}
      <Toolbar>
        <FilterDropdown value={filter} onValueChange={setFilter} options={FILTERS} />
        <SearchInput value={search} onChange={setSearch} placeholder="Search speakers" />
      </Toolbar>
      {loadFailed ? <LoadError what="your speakers" onRetry={retryLoad} /> : !data ? <LoadingArea /> : (
        <DataTable
          columns={columns}
          data={shown}
          getRowKey={(r) => r.record.id}
          empty={rows.length
            ? <EmptyState icon={Contact} title="No matching speakers" description="No speaker matches the search and filter." />
            : <EmptyState icon={Contact} title="No speakers yet" description="Add people under Speakers. Each of them gets their own page here." />}
        />
      )}
      {dialog}
    </MainScreenWrapper>
  );
}
