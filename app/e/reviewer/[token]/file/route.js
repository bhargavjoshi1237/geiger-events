import { withLink } from "@/lib/conference/links";
import { reviewFile } from "@/lib/conference/review_server";

// POST { id, fileId }: a short-lived download of a file that came with one of this reviewer's proposals.
export async function POST(request, { params }) {
  return withLink("reviewer", request, params, ({ sb, link, body }) => reviewFile(sb, link, body), { limit: 200 });
}
