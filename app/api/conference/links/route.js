import { emailLink, linkSubject } from "@/lib/conference/link_subjects";
import { ensureLink, linkPath, revokeLink } from "@/lib/conference/links";
import { LINK_KINDS } from "@/lib/conference/link_token";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

// POST { kind, id, action: "send" | "remind" | "copy" | "replace" | "revoke" }: the link to someone's own page.
export async function POST(request) {
  const body = await readJson(request);
  let subject;
  const project = async (sb) => {
    if (!LINK_KINDS.includes(body.kind)) throw new ApiError("invalid_request", 400, "That kind of page doesn't exist.");
    subject = await linkSubject(sb, body.kind, requireUuid(body.id));
    if (!subject) throw new ApiError("not_found", 404, "That record wasn't found. Save it first.");
    return subject.projectId;
  };
  return withStaff(request, project, body.kind === "affiliate" ? "affiliates.manage" : "events.event.edit", async ({ sb, projectId, userId }) => {
    if (body.action === "revoke") {
      await revokeLink(sb, body.kind, subject.id);
      return { revoked: true };
    }
    if (body.action === "send" || body.action === "remind") {
      const result = await emailLink(sb, subject, { kind: body.action === "remind" ? "remind" : "invite", userId, request });
      if (result.error) throw new ApiError("not_sent", 409, result.error);
      return result;
    }
    const event = await subject.event();
    const link = await ensureLink(sb, { projectId, kind: body.kind, subjectId: subject.id, event, email: subject.email, userId, renew: body.action === "replace", lasting: body.kind === "affiliate" });
    return { url: `${guestBaseUrl(request)}${linkPath(link)}` };
  });
}
