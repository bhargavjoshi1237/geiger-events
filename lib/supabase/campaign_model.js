// A campaigns row as the screens and the API see it.
export function normalizeCampaign(row) {
  if (!row) return null;
  const bag = (v) => (v && typeof v === "object" ? v : {});
  return {
    ...bag(row.metadata),
    id: row.id,
    projectId: row.project_id ?? null,
    name: row.name ?? "Untitled campaign",
    channel: row.channel ?? "email",
    type: row.type ?? "newsletter",
    status: row.status ?? "draft",
    segmentId: row.segment_id ?? null,
    eventId: row.event_id ?? null,
    scheduledAt: row.scheduled_at ?? null,
    sentAt: row.sent_at ?? null,
    startedAt: row.started_at ?? null,
    // Set once a list of real people was written out. Older campaigns were marked "sent" without one.
    expandedAt: row.expanded_at ?? null,
    error: row.error ?? "",
    content: bag(row.content),
    audience: bag(row.audience),
    schedule: bag(row.schedule),
    ab: bag(row.ab),
    metrics: bag(row.metrics),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? null,
  };
}
