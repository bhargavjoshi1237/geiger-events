import { recordById } from "@/lib/conference/db";
import { fileUrl, finishUpload, removeFile, startUpload } from "@/lib/conference/files";
import { isId, withLink } from "@/lib/conference/links";

// POST { action: "start" | "finish" | "remove" | "open", … }: a speaker's own files.
export async function POST(request, { params }) {
  return withLink("speaker", request, params, async ({ sb, link, body }) => {
    const speaker = await recordById(sb, link.subject_id, "speaker");
    if (!speaker) return { error: "The organizer has removed this page.", status: 404 };
    if (body.action === "start") return startUpload(sb, speaker, { name: body.name, size: body.size, type: body.type, purpose: body.purpose });
    if (!isId(body.id)) return { error: "That file wasn't found.", status: 404 };
    if (body.action === "finish") return finishUpload(sb, speaker, body.id);
    if (body.action === "remove") return removeFile(sb, speaker, body.id, { by: "guest" });
    const url = await fileUrl(sb, speaker.id, body.id);
    return url ? { url } : { error: "That file wasn't found.", status: 404 };
  });
}
