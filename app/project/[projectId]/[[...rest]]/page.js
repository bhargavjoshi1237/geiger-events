"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ComingSoonScreen } from "@/components/internal/screens/coming_soon";
import { getScreen } from "@/components/internal/screens/registry";
import { workspaceNav } from "@/components/internal/sidebar/sidebar_nav";
import { DEFAULT_TAB, useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { useProject, pickDefaultProjectId } from "@/context/project-context";
import { useRbac } from "@/context/rbac-context";
import { useVisibleNav } from "@/lib/hooks/use-visible-nav";
import { WORKSPACE_PERMISSIONS, tabPermissionKey } from "@/lib/rbac";
import { AccessPausedState, LoadingArea, NoProjectsState, NotInYourRoleState } from "@/components/internal/workspace/workspace_states";

const KNOWN = new Set(WORKSPACE_PERMISSIONS.map((p) => p.key));

// A sub-screen is opened by its section's permission; a screen with no permission of its own is open to everyone on the project.
function screenPermission(tab) {
  const parent = workspaceNav.find((item) => item.title === tab || item.subItems?.some((sub) => sub.title === tab));
  const key = tabPermissionKey(parent?.title || tab);
  return KNOWN.has(key) ? key : null;
}

function ScreenArea({ tab, activeItem, Screen }) {
  const router = useRouter();
  const { project, projects, loading } = useProject();
  const { can, blocked, loading: checking } = useRbac();
  const { setTab } = useWorkspaceUrl();
  const nav = useVisibleNav();
  const key = screenPermission(tab);
  const allowed = !key || can(key);
  // Someone who can't open the start screen lands on the first one they can.
  const landing = !checking && !blocked && !allowed && tab === DEFAULT_TAB ? nav[0]?.title : null;

  useEffect(() => {
    if (loading || project) return;
    const fallback = pickDefaultProjectId(projects);
    if (fallback) router.replace(`/project/${fallback}`);
  }, [loading, project, projects, router]);

  useEffect(() => {
    if (project && landing && landing !== tab) setTab(landing);
  }, [project, landing, tab, setTab]);

  if (loading) return <LoadingArea />;
  if (projects.length === 0) return <NoProjectsState />;
  if (!project || (landing && landing !== tab)) return <LoadingArea />;
  if (blocked) return <AccessPausedState projectName={project.name} />;
  if (!checking && !allowed) return <NotInYourRoleState title={activeItem.title} />;

  return (
    <div key={`${project.id}:${activeItem.title}`} data-screen-root className="h-full">
      {Screen ? (
        <Screen />
      ) : (
        <ComingSoonScreen title={activeItem.title} icon={activeItem.icon} />
      )}
    </div>
  );
}

export default function ProjectWorkspacePage() {
  const { tab: currentTab } = useWorkspaceUrl();

  const findActiveItem = () => {
    for (const item of workspaceNav) {
      if (item.title === currentTab) return item;
      const sub = item.subItems?.find((s) => s.title === currentTab);
      if (sub) return sub;
    }
    return workspaceNav[0] || { title: "Overview" };
  };

  return (
    <ScreenArea tab={currentTab} activeItem={findActiveItem()} Screen={getScreen(currentTab)} />
  );
}
