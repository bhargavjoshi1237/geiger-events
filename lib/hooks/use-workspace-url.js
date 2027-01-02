"use client";

import { createContext, useCallback, useContext } from "react";
import {
  useRouter,
  usePathname,
  useSearchParams,
  useParams,
} from "next/navigation";
import { showPath } from "@/lib/workspace/navigate";
import { tabToSlug, slugToTab } from "@/lib/workspace/tabs";

export const DEFAULT_TAB = "Overview";
export const DEFAULT_SECTION = "overview";

export const WorkspaceUrlContext = createContext(null);

export function useWorkspaceUrl() {
  const override = useContext(WorkspaceUrlContext);
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const searchParams = useSearchParams();

  const projectId = params?.projectId || null;
  // The tab comes from the pathname: showPath changes it without the router, which useParams doesn't follow.
  const parts = pathname.split("/").filter(Boolean);
  const tabSlug = parts[0] === "project" ? parts[2] : null;
  const tab = (tabSlug && slugToTab(tabSlug)) || DEFAULT_TAB;

  const eventId = searchParams.get("event") || null;
  const section = searchParams.get("section") || DEFAULT_SECTION;
  const workflowId = searchParams.get("workflow") || null;
  const venueId = searchParams.get("venue") || null;
  const recordId = searchParams.get("record") || null;

  const buildUrl = useCallback(
    (next) => {
      const pid = next.project !== undefined ? next.project : projectId;
      if (!pid) return pathname; // no active project — nothing to navigate to
      const nextTab = next.tab !== undefined ? next.tab : tab;
      const slug =
        nextTab && nextTab !== DEFAULT_TAB ? tabToSlug(nextTab) : "";
      let path = `/project/${pid}`;
      if (slug) path += `/${slug}`;

      const qp = new URLSearchParams();
      const ev = next.event !== undefined ? next.event : eventId;
      const sec = next.section !== undefined ? next.section : section;
      const wf = next.workflow !== undefined ? next.workflow : workflowId;
      const vn = next.venue !== undefined ? next.venue : venueId;
      const rc = next.record !== undefined ? next.record : recordId;
      if (ev) qp.set("event", ev);
      if (vn) qp.set("venue", vn);
      if (rc) qp.set("record", rc);
      if (sec && sec !== DEFAULT_SECTION) qp.set("section", sec);
      if (wf) qp.set("workflow", wf);

      const qs = qp.toString();
      return qs ? `${path}?${qs}` : path;
    },
    [projectId, tab, eventId, section, workflowId, venueId, recordId],
  );

  const apply = useCallback(
    (next, { replace = false } = {}) => {
      const url = buildUrl(next);
      if (next.project !== undefined || !projectId) router.push(url, { scroll: false });
      else showPath(url, { replace });
    },
    [router, buildUrl, projectId],
  );

  const setProject = useCallback(
    (id) =>
      apply({
        project: id,
        event: null,
        section: null,
        workflow: null,
        venue: null,
        record: null,
      }),
    [apply],
  );
  const setTab = useCallback(
    (next) =>
      apply({
        tab: next,
        event: null,
        section: null,
        workflow: null,
        venue: null,
        record: null,
      }),
    [apply],
  );
  const openEvent = useCallback(
    (id) => apply({ event: id, section: null }),
    [apply],
  );
  const openEventInTab = useCallback(
    (id, nextTab) => apply({ tab: nextTab, event: id, section: null }),
    [apply],
  );
  // Switch event but stay on the same kind of section (the workspace's event switcher).
  const openEventSection = useCallback(
    (id, nextSection) => apply({ event: id, section: nextSection }),
    [apply],
  );
  const closeEvent = useCallback(
    () => apply({ event: null, section: null }),
    [apply],
  );
  const setSection = useCallback(
    (next) => apply({ section: next }, { replace: true }),
    [apply],
  );

  const openWorkflow = useCallback((id) => apply({ workflow: id }), [apply]);
  const closeWorkflow = useCallback(() => apply({ workflow: null }), [apply]);
  const openWorkflowInTab = useCallback(
    (id, nextTab) => apply({ tab: nextTab, workflow: id }),
    [apply],
  );

  const openVenue = useCallback(
    (id) => apply({ venue: id, section: null }),
    [apply],
  );
  const openVenueInTab = useCallback(
    (id, nextTab, nextSection = null) =>
      apply({ tab: nextTab, venue: id, section: nextSection, event: null, workflow: null, record: null }),
    [apply],
  );
  const closeVenue = useCallback(
    () => apply({ venue: null, section: null }),
    [apply],
  );

  const openRecord = useCallback(
    (id) => apply({ record: id, section: null }),
    [apply],
  );
  const closeRecord = useCallback(
    () => apply({ record: null, section: null }),
    [apply],
  );
  // Jump to another screen with one of its records open (e.g. a booth's hall in the floor plan editor).
  const openRecordInTab = useCallback(
    (id, nextTab) =>
      apply({ tab: nextTab, record: id, event: null, section: null, workflow: null, venue: null }),
    [apply],
  );

  if (override) return override;

  return {
    projectId,
    tab,
    eventId,
    section,
    workflowId,
    venueId,
    recordId,
    setProject,
    setTab,
    openEvent,
    openEventInTab,
    openEventSection,
    closeEvent,
    setSection,
    openWorkflow,
    closeWorkflow,
    openWorkflowInTab,
    openVenue,
    openVenueInTab,
    closeVenue,
    openRecord,
    closeRecord,
    openRecordInTab,
  };
}
