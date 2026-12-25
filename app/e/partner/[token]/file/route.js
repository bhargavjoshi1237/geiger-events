import { fileUrl, finishUpload, removeFile, startUpload } from "@/lib/conference/files";
import { isId, withLink } from "@/lib/conference/links";
import { partnerById } from "@/lib/conference/partner_server";

// POST { action: "start" | "finish" | "remove" | "open", … }: a partner's own files, such as artwork for the stand.
export async function POST(request, { params }) {
  return withLink("partner", request, params, async ({ sb, link, body }) => {
    const partner = await partnerById(sb, link.subject_id);
    if (!partner) return { error: "The organizer has removed this page.", status: 404 };
    if (body.action === "start") return startUpload(sb, partner, { name: body.name, size: body.size, type: body.type, purpose: "document" });
    if (!isId(body.id)) return { error: "That file wasn't found.", status: 404 };
    if (body.action === "finish") return finishUpload(sb, partner, body.id);
    if (body.action === "remove") return removeFile(sb, partner, body.id, { by: "guest" });
    const url = await fileUrl(sb, partner.id, body.id);
    return url ? { url } : { error: "That file wasn't found.", status: 404 };
  });
}
