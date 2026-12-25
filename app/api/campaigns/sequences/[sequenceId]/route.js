import { loadOwned, readJson, requireUuid, UUID, withStaff } from "@/lib/messaging/guard";
import { enrolAudience } from "@/lib/sequences/server";
import { ApiError } from "@/lib/staff_access/errors";

const loadSequence = async (sb, id) => {
  const row = await loadOwned(sb, "campaign_assets", id, "That sequence wasn't found.");
  if (row.module !== "sequence") throw new ApiError("not_found", 404, "That sequence wasn't found.");
  return row;
};
const idOrNull = (v) => (UUID.test(String(v || "")) ? v : null);

// POST { audience, segmentId, eventId, preview } — adds people to a sequence, or only counts them.
export async function POST(request, { params }) {
  const { sequenceId } = await params;
  let row;
  return withStaff(request, async (sb) => (row = await loadSequence(sb, sequenceId)).project_id, "events.campaigns.view", async ({ sb }) => {
    const body = await readJson(request);
    const a = body.audience && typeof body.audience === "object" ? body.audience : {};
    return enrolAudience(sb, row, {
      audience: { source: ["contacts", "event", "followers"].includes(a.source) ? a.source : "contacts", eventId: idOrNull(a.eventId), guests: String(a.guests || "going"), ...(typeof a.consentOnly === "boolean" ? { consentOnly: a.consentOnly } : {}) },
      segmentId: idOrNull(body.segmentId), eventId: idOrNull(body.eventId), preview: body.preview === true,
    });
  });
}

// DELETE { personId } — takes one person out; they get nothing more from this sequence.
export async function DELETE(request, { params }) {
  const { sequenceId } = await params;
  return withStaff(request, async (sb) => (await loadSequence(sb, sequenceId)).project_id, "events.campaigns.view", async ({ sb }) => {
    const { personId } = await readJson(request);
    requireUuid(personId);
    const { error } = await sb.from("sequence_enrolments").update({ status: "stopped", reason: "Taken out by your team.", finished_at: new Date().toISOString() }).eq("id", personId).eq("sequence_id", sequenceId).eq("status", "active");
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}
