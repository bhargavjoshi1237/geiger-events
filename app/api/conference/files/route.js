import { recordById, rows } from "@/lib/conference/db";
import { fileUrl, finishUpload, removeFile, startUpload } from "@/lib/conference/files";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

const MODULES = ["speaker", "paper", "sponsor", "exhibitor"];

// POST { recordId, action: "start" | "finish" | "remove" | "open", … }: the team's side of a speaker's or partner's files.
export async function POST(request) {
  const body = await readJson(request);
  let record;
  const project = async (sb) => {
    const [found] = await rows(sb.from("conference_records").select("module").eq("id", requireUuid(body.recordId, "record")), "record");
    record = found && MODULES.includes(found.module) ? await recordById(sb, body.recordId, found.module) : null;
    if (!record) throw new ApiError("not_found", 404, "That record wasn't found.");
    return record.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb }) => {
    const done = (result) => {
      if (result.error) throw new ApiError("invalid_request", result.status || 400, result.error);
      return result;
    };
    if (body.action === "start") return done(await startUpload(sb, record, { name: body.name, size: body.size, type: body.type, purpose: body.purpose, by: "team" }));
    requireUuid(body.id, "file");
    if (body.action === "finish") return done(await finishUpload(sb, record, body.id));
    if (body.action === "remove") return done(await removeFile(sb, record, body.id));
    const url = await fileUrl(sb, record.id, body.id);
    return done(url ? { url } : { error: "That file wasn't found.", status: 404 });
  });
}
