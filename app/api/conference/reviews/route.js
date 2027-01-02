import { recordById } from "@/lib/conference/db";
import { addReviewer, assignReviewer, dropReview, dropReviewer, reviewById, reviewerById } from "@/lib/conference/review_server";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

const gone = (what) => new ApiError("not_found", 404, `That ${what} wasn't found. Reload the page.`);
const refuse = (result) => {
  if (result.error) throw new ApiError("invalid_request", 400, result.error);
  return result;
};

// POST: who reviews a talk proposal. { action: "assign", paperId, reviewerId | name + email } for one proposal, { action: "assign", reviewerId }
// for every open one, { action: "invite", projectId, name, email }, { action: "remove", reviewId } or { action: "dismiss", reviewerId }.
export async function POST(request) {
  const body = await readJson(request);
  let paper = null;
  let reviewer = null;
  let review = null;
  const project = async (sb) => {
    if (body.action === "remove") {
      review = await reviewById(sb, requireUuid(body.reviewId, "review"));
      if (!review) throw gone("review");
      return review.project_id;
    }
    if (body.paperId) {
      paper = await recordById(sb, requireUuid(body.paperId, "proposal"), "paper");
      if (!paper) throw new ApiError("not_found", 404, "That proposal wasn't found. Save it first.");
    }
    if (body.reviewerId) {
      reviewer = await reviewerById(sb, requireUuid(body.reviewerId, "reviewer"));
      if (!reviewer || (paper && paper.project_id !== reviewer.project_id)) throw gone("reviewer");
    }
    return paper?.project_id || reviewer?.project_id || body.projectId;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb, projectId, userId }) => {
    if (body.action === "remove") {
      await dropReview(sb, review);
      return { removed: true };
    }
    if (body.action === "dismiss" && reviewer) {
      await dropReviewer(sb, reviewer);
      return { removed: true };
    }
    if (body.action === "invite") return { reviewer: refuse(await addReviewer(sb, { projectId, userId, body })).reviewer };
    if (body.action === "assign" && (paper || reviewer)) {
      const who = reviewer || refuse(await addReviewer(sb, { projectId, userId, body })).reviewer;
      return refuse(await assignReviewer(sb, who, paper));
    }
    throw new ApiError("invalid_request", 400, "Choose a reviewer.");
  });
}
