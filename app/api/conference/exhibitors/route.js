import { ensureExhibitor } from "@/lib/conference/partner_server";
import { eventById, rows } from "@/lib/conference/db";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

// POST { assignmentId }: the exhibitor behind a booth, so the team can send them their own page.
export async function POST(request) {
  const body = await readJson(request);
  const project = async (sb) => {
    const [booth] = await rows(sb.from("booth_assignments").select("event_id").eq("id", requireUuid(body.assignmentId, "booth")), "booth");
    const event = booth && (await eventById(sb, booth.event_id));
    if (!event) throw new ApiError("not_found", 404, "That booth wasn't found.");
    return event.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb }) => {
    const row = await ensureExhibitor(sb, body.assignmentId);
    if (!row) throw new ApiError("conflict", 409, "That booth isn't taken any more.");
    return { exhibitor: { id: row.id, name: row.name, config: { contactEmail: row.config?.contactEmail || "" } } };
  });
}
