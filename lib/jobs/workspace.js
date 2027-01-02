import { automationEngine } from "@/lib/workspace/process/engine";
import { processStore } from "@/lib/workspace/process/store";
import { copyService } from "@/lib/workspace/server/copy_instance";
import { workspaceStore } from "@/lib/workspace/server/store";

const DAY = 86_400_000;

// Due event workspace automations: schedules, waits and retries.
export async function runWorkspaceAutomations({ budgetMs = 40_000 } = {}) {
  return { ok: true, ...(await automationEngine.process({ budgetMs })) };
}

// Daily upkeep: empties trash older than 30 days, resumes stalled copies and trims the run log.
export async function runWorkspaceMaintenance() {
  const purged = await workspaceStore.purge(new Date(Date.now() - 30 * DAY).toISOString());
  let removedFiles = 0;
  try {
    await workspaceStore.removeFiles(purged.paths ?? []);
    removedFiles = purged.paths?.length ?? 0;
  } catch (error) {
    console.error("[workspace] file cleanup failed", error);
  }
  const stalled = await workspaceStore.stalledJobs(new Date(Date.now() - 10 * 60_000).toISOString());
  let resumed = 0;
  for (const job of stalled) {
    const context = { projectId: job.project_id, eventId: job.event_id, principal: { kind: "staff", id: job.created_by } };
    try {
      await copyService.advance(context, job.id, { budgetMs: 8_000 });
      resumed++;
    } catch (error) {
      console.error("[workspace] copy resume failed", job.id, error);
    }
  }
  try {
    await processStore.housekeeping();
  } catch (error) {
    console.error("[workspace] log trim failed", error);
  }
  return { ok: true, purgedRecords: purged.records ?? 0, removedFiles, resumed };
}
