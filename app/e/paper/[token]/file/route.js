import { recordById } from "@/lib/conference/db";
import { fileUrl, finishUpload, removeFile, startUpload } from "@/lib/conference/files";
import { isId, withLink } from "@/lib/conference/links";

// POST { action: "start" | "finish" | "remove" | "open", … }: an author's supporting files.
export async function POST(request, { params }) {
  return withLink("paper", request, params, async ({ sb, link, body }) => {
    const paper = await recordById(sb, link.subject_id, "paper");
    if (!paper) return { error: "The organizer has removed this proposal.", status: 404 };
    if (body.action === "start") return startUpload(sb, paper, { name: body.name, size: body.size, type: body.type, purpose: "document" });
    if (!isId(body.id)) return { error: "That file wasn't found.", status: 404 };
    if (body.action === "finish") return finishUpload(sb, paper, body.id);
    if (body.action === "remove") return removeFile(sb, paper, body.id, { by: "guest" });
    const url = await fileUrl(sb, paper.id, body.id);
    return url ? { url } : { error: "That file wasn't found.", status: 404 };
  });
}
