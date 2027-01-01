"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Copy, ExternalLink, Eye, GitCompare, History, Pencil, Trash2 } from "lucide-react";

import { ActionMenu, LogoLoading } from "@geiger/ui";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { EditorSectionHeader, LoadError, SearchInput, SectionCard, SectionEmpty, SegmentedTabs, Toolbar } from "@/components/internal/shared/screen_kit";
import { ListPagination, usePagination } from "@/components/internal/shared/pagination";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { isKept, liveVersion, titleOf, whatHappened, when } from "@/lib/events/versions/words";
import { deleteVersion, duplicateVersion, renameVersion } from "@/lib/supabase/event_versions";
import { NameDialog } from "./name_dialog";
import { SchedulesCard } from "./schedules_card";
import { SharedPagesCard, openSharedPage } from "./shared_pages";
import { useNames, useVersions } from "./use_versions";
import { useVersionView } from "./use_version_view";
import { liveLabel } from "./version_dialog";

const TABS = [{ value: "all", label: "All" }, { value: "saved", label: "Saved" }, { value: "automatic", label: "Automatic" }];
const EMPTY = {
  saved: "Versions you name or save yourself show up here.",
  automatic: "Every save is kept here from now on.",
};
const NAMING = { description: "A version with a name is never cleared away.", action: "Save Name" };
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function VersionsSection({ event, headerItem, unsaved, onReload }) {
  const { data, reload, retry } = useVersions(event, unsaved, onReload);
  const names = useNames(event.projectId);
  const { confirm, dialog } = useConfirm();
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState(null);

  const who = (version) => (version.createdBy ? names[version.createdBy] || "Someone on your team" : "");
  const aboutOf = (version) => [version.name && `Version ${version.number}`, whatHappened(version), who(version), when(version.updatedAt, here(), { zone: false })].filter(Boolean).join(" · ");
  const { show, preview, view } = useVersionView({
    event, unsaved, aboutOf,
    onLive: (saved) => { onReload(saved); reload(); },
    onScheduled: reload,
    onClosed: reload,
  });

  const versions = data?.versions || [];
  const term = search.trim().toLowerCase();
  const shown = versions.filter((version) => (tab === "all" || isKept(version) === (tab === "saved")) && (!term || `${titleOf(version)} ${aboutOf(version)}`.toLowerCase().includes(term)));
  const paging = usePagination(shown, { pageSize: 25, resetKey: `${tab} ${term}` });

  const rename = async (name) => {
    const ok = await renameVersion(renaming.id, name);
    if (ok) reload();
    else toast.error("Couldn't rename this version. Try again.");
    return ok;
  };
  const duplicate = async (version) => {
    const done = await duplicateVersion(version.id);
    if (done?.id) toast.success(`Copied to Version ${done.number}.`);
    else toast.error(done?.missing ? "This version was deleted." : "Couldn't duplicate this version. Try again.");
    reload();
  };
  const remove = async (version) => {
    const yes = await confirm({ title: `Delete ${titleOf(version)}?`, description: "You can't get it back. The event itself stays as it is.", cancel: "Keep Version", action: "Delete Version", destructive: true });
    if (!yes) return;
    const done = await deleteVersion(version.id);
    if (done?.ok || done?.missing) toast.success("Version deleted.");
    else toast.error(done?.refused || "Couldn't delete this version. Try again.");
    reload();
  };

  const body = () => {
    if (!data) return <div className="flex min-h-[45vh] items-center justify-center"><LogoLoading size={48} /></div>;
    if (data.failed) return <LoadError what="the versions" onRetry={retry} />;
    if (data.absent) return <SectionEmpty icon={History} title="Versions aren't available yet" description="Everything else on this event works as usual." />;
    if (!versions.length) return <SectionEmpty icon={History} title="No versions yet" description="The next time you save a change, the event from before it and after it are both kept here." />;
    const liveId = liveVersion(data);
    return (
      <>
        <SchedulesCard schedules={data.schedules} timezone={event.timezone} onChanged={reload} />
        <SharedPagesCard event={event} versions={versions} />
        <Toolbar>
          <SegmentedTabs tabs={TABS} value={tab} onChange={setTab} />
          <SearchInput value={search} onChange={setSearch} placeholder="Search versions…" />
        </Toolbar>
        {shown.length ? (
          <SectionCard bodyPadding={false}>
            <ul className="divide-y divide-border">
              {paging.pageItems.map((version) => {
                const isLive = version.id === liveId;
                return (
                  <li key={version.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                        <span className="truncate">{titleOf(version)}</span>
                        {isLive ? <Badge>{event.status === "Draft" ? "Current" : "Live"}</Badge> : null}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-text-secondary">{aboutOf(version)}</p>
                    </div>
                    {isLive ? null : <Button size="sm" variant="outline" className="shrink-0" aria-label={`${liveLabel(event)}: ${titleOf(version)}`} onClick={() => show(version)}>{liveLabel(event)}</Button>}
                    <ActionMenu
                      label={`More for ${titleOf(version)}`}
                      items={[
                        !isLive && { icon: GitCompare, label: "See Changes", onSelect: () => show(version) },
                        { icon: Eye, label: "Preview Page", onSelect: () => preview(version) },
                        { icon: ExternalLink, label: "Open Shared Page", onSelect: () => openSharedPage(event.id, { versionId: version.id }).then((ok) => ok && reload()) },
                        !isLive && { icon: CalendarClock, label: "Schedule", onSelect: () => show(version, { scheduling: true }) },
                        { separator: true },
                        { icon: Pencil, label: version.name ? "Rename" : "Name", onSelect: () => setRenaming({ ...version, ...NAMING, title: `Name Version ${version.number}` }) },
                        { icon: Copy, label: "Duplicate", onSelect: () => duplicate(version) },
                        { separator: true },
                        { icon: Trash2, label: "Delete", destructive: true, onSelect: () => remove(version) },
                      ]}
                    />
                  </li>
                );
              })}
            </ul>
          </SectionCard>
        ) : (
          <SectionEmpty icon={History} title={term ? "No versions match" : "Nothing here yet"} description={term ? "Try another name or person." : EMPTY[tab]} />
        )}
        <ListPagination {...paging} itemLabel="versions" />
      </>
    );
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Versions"}
        description={headerItem?.desc || "Every save is kept. Make any version live now or at a set time, and go back whenever you want."}
      />
      {body()}
      <NameDialog
        ask={renaming}
        onSubmit={rename}
        onClose={() => setRenaming(null)}
      />
      {view}
      {dialog}
    </div>
  );
}
