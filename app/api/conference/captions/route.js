import { rows } from "@/lib/conference/db";
import { isSecretsConfigured } from "@/lib/connections/secrets";
import { addCaptionFile, connectAssembly, disconnectAssembly, startCaptions } from "@/lib/live/captions_server";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

const refuse = (message) => new ApiError("invalid_request", 400, message);
const done = (result) => {
  if (result.error) throw refuse(result.error);
  return result;
};

// POST { projectId, action: "connect" | "disconnect", key, region }, { recordingId, action: "start" | "upload", language, text } or { id, action: "show" | "hide" | "delete" }.
export async function POST(request) {
  const body = await readJson(request);
  const { action } = body;
  if (action === "connect" || action === "disconnect") {
    return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId, userId }) => {
      if (action === "connect" && !isSecretsConfigured()) throw new ApiError("unavailable", 503, "This server can't store credentials yet. GEIGER_SECRETS_KEY has to be set first.");
      if (action === "connect") return done(await connectAssembly(sb, { projectId, userId, key: body.key, region: body.region }));
      await disconnectAssembly(sb, projectId);
      return { ok: true };
    });
  }
  let found = null;
  const project = async (sb) => {
    [found] = body.recordingId
      ? await rows(sb.from("conference_records").select("id,project_id,config").eq("id", requireUuid(body.recordingId, "video")).in("module", ["recording", "simulive"]).is("deleted_at", null), "video")
      : await rows(sb.from("recording_captions").select("id,project_id").eq("id", requireUuid(body.id, "captions")), "captions");
    if (!found) throw new ApiError("not_found", 404, "That wasn't found. Reload the page.");
    return found.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb, userId }) => {
    if (body.recordingId) {
      if (action === "start") return done(await startCaptions(sb, found, { language: body.language, userId }));
      if (action === "upload") return done(await addCaptionFile(sb, found, { text: body.text, language: body.language, userId }));
    } else if (action === "delete") {
      await rows(sb.from("recording_captions").delete().eq("id", found.id).select("id"), "delete");
      return { ok: true };
    } else if (action === "show" || action === "hide") {
      await rows(sb.from("recording_captions").update({ shown: action === "show", updated_at: new Date().toISOString() }).eq("id", found.id).select("id"), "show");
      return { ok: true };
    }
    throw refuse("Unknown action.");
  });
}
