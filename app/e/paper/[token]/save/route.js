import { recordById } from "@/lib/conference/db";
import { paperInput } from "@/lib/conference/input";
import { withLink } from "@/lib/conference/links";
import { editPaper, paperPage, withdrawPaper } from "@/lib/conference/paper_server";

// POST { withdraw: true } or { fields: {…} }: an author's changes to their own proposal.
export async function POST(request, { params }) {
  return withLink("paper", request, params, async ({ sb, link, body }) => {
    const paper = await recordById(sb, link.subject_id, "paper");
    const page = paper && (await paperPage(sb, link));
    if (!page) return { error: "The organizer has removed this proposal.", status: 404 };
    if (body.withdraw === true) {
      if (page.view.status === "Withdrawn") return { view: page.view };
      await withdrawPaper(sb, paper);
    } else {
      if (!page.view.canEdit) return { error: "This proposal can't be changed any more.", status: 409 };
      const input = paperInput({ ...body.fields, email: page.view.email }, { tracks: page.view.tracks });
      if (input.error) return input;
      await editPaper(sb, paper, input.values);
    }
    return { view: (await paperPage(sb, link)).view };
  });
}
