import { withLink } from "@/lib/conference/links";
import { saveReview } from "@/lib/conference/review_server";

// POST { id, score, comment }: a reviewer's score for one of their own proposals.
export async function POST(request, { params }) {
  return withLink("reviewer", request, params, ({ sb, link, body }) => saveReview(sb, link, body), { limit: 200 });
}
