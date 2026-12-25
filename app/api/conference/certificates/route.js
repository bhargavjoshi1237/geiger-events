import { candidates, issueCertificates, remailCertificate, revokeCertificate } from "@/lib/conference/certificate_server";
import { recordById, rows } from "@/lib/conference/db";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

// POST { id, action: "check" | "issue" | "revoke" | "email", … }: who has earned a certificate, and giving it to them.
export async function POST(request) {
  const body = await readJson(request);
  const project = async (sb) => {
    const [found] = await rows(sb.from("conference_records").select("project_id").eq("id", requireUuid(body.id, "certificate")).eq("module", "certificate").is("deleted_at", null), "certificate");
    if (!found) throw new ApiError("not_found", 404, "That certificate wasn't found. Save it first.");
    return found.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb, userId }) => {
    const template = await recordById(sb, body.id, "certificate");
    const done = (result) => {
      if (result.error) throw new ApiError("invalid_request", 400, result.error);
      return result;
    };
    const state = async () => {
      const found = await candidates(sb, template);
      return found.error ? { problem: found.error, issued: [], waiting: [], earned: 0, checkedIn: 0 } : { eventId: found.event.id, issued: found.issued, waiting: found.waiting.slice(0, 200), waitingCount: found.waiting.length, earned: found.earned, checkedIn: found.checkedIn };
    };
    if (body.action === "issue") return { ...done(await issueCertificates(sb, template, { userId, mail: body.mail !== false })), state: await state() };
    if (body.action === "revoke") return { ...done(await revokeCertificate(sb, template, requireUuid(body.certificateId, "certificate"), body.reason)), state: await state() };
    if (body.action === "email") return done(await remailCertificate(sb, template, requireUuid(body.certificateId, "certificate")));
    return { state: await state() };
  });
}
