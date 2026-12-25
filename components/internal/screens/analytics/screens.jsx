"use client";

import React, { useEffect, useMemo, useState } from "react";

import { RecordsScreen } from "@/components/internal/shared/records/records_kit";
import { useProject } from "@/context/project-context";
import { analyticsApi, listReportEvents, loadReportSchedule } from "@/lib/supabase/analytics";
import { reportModule } from "./modules";

// Scheduled Reports is a record set; the other Analytics items are dashboards over the report functions (lib/supabase/analytics.js).

export { SalesScreen as SalesDashboardScreen } from "./sales";
export { AttendanceScreen as AttendanceDashboardScreen } from "./sales";
export { CrossEventScreen as CrossEventDashboardScreen } from "./sales";
export { RealtimeScreen as RealtimeDashboardScreen } from "./sales";
export { TrafficScreen as TrafficDashboardScreen } from "./acquisition";
export { FunnelScreen as FunnelDashboardScreen } from "./acquisition";
export { EmailScreen as EmailDashboardScreen } from "./acquisition";
export { EngagementScreen as EngagementDashboardScreen } from "./acquisition";
export { SponsorScreen as SponsorDashboardScreen } from "./value";
export { ForecastScreen as ForecastDashboardScreen } from "./value";
export { SurveysScreen as SurveysDashboardScreen } from "./value";
export { DemographicsScreen as DemographicsDashboardScreen } from "./value";

export function ScheduledReportsScreen() {
  const { projectId } = useProject();
  const [events, setEvents] = useState([]);
  const [schedule, setSchedule] = useState(() => new Map());
  const [saves, setSaves] = useState(0);
  useEffect(() => {
    let alive = true;
    if (projectId) listReportEvents(projectId).then((rows) => alive && setEvents(rows));
    return () => {
      alive = false;
    };
  }, [projectId]);
  useEffect(() => {
    let alive = true;
    if (projectId) loadReportSchedule(projectId).then((map) => alive && setSchedule(map));
    return () => {
      alive = false;
    };
  }, [projectId, saves]);
  // Saving changes who a report is sent for and when, so the server's view is read again after it.
  const api = useMemo(() => {
    const after = (run) => async (...args) => {
      const result = await run(...args);
      setSaves((n) => n + 1);
      return result;
    };
    return { ...analyticsApi, create: after(analyticsApi.create), update: after(analyticsApi.update) };
  }, []);
  const mod = useMemo(() => reportModule({ events, schedule }), [events, schedule]);
  return <RecordsScreen mod={mod} api={api} />;
}
