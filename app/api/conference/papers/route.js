import { recordById, rows } from "@/lib/conference/db";
import { decidePaper } from "@/lib/conference/paper_server";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

// POST { id, decision: "Accepted" | "Waitlisted" | "Rejected", note }: decides a proposal and tells its author.
export async function POST(request) {
  const body = await readJson(request);
  const project = async (sb) => {
    const [found] = await rows(sb.from("conference_records").select("project_id").eq("id", requireUuid(body.id, "proposal")).eq("module", "paper").is("deleted_at", null), "paper");
    if (!found) throw new ApiError("not_found", 404, "That proposal wasn't found. Save it first.");
    return found.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb }) => {
    const result = await decidePaper(sb, await recordById(sb, body.id, "paper"), { decision: body.decision, note: body.note, request });
    if (result.error) throw new ApiError("invalid_request", 400, result.error);
    return result;
  });
}
