import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { cleanEmail, cleanPhone } from "@/lib/messaging/people";
import { loadSenders } from "@/lib/messaging/context";
import { ApiError } from "@/lib/staff_access/errors";

const MOST = 500;

// POST { projectId, channel, addresses } — people the team was asked not to write to.
export async function POST(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.campaigns.view", async ({ sb, projectId }) => {
    const channel = ["email", "sms", "whatsapp"].includes(body.channel) ? body.channel : "email";
    const typed = (Array.isArray(body.addresses) ? body.addresses : []).map(String);
    if (!typed.length) throw new ApiError("invalid_request", 400, "Type at least one address.");
    if (typed.length > MOST) throw new ApiError("invalid_request", 400, `Add at most ${MOST} at a time.`);
    const code = channel === "email" ? "" : (await loadSenders(sb, [projectId])).get(projectId)?.countryCode;
    const good = [...new Set(typed.map((v) => (channel === "email" ? cleanEmail(v) : cleanPhone(v, code))).filter(Boolean))];
    if (!good.length) throw new ApiError("invalid_request", 400, channel === "email" ? "Those aren't valid email addresses." : "Those aren't valid phone numbers. Include the country code.");
    const { error } = await sb.from("message_optouts").upsert(good.map((address) => ({ project_id: projectId, channel, address, reason: "added_by_team" })), { onConflict: "project_id,channel,address", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    return { added: good.length, invalid: typed.length - good.length };
  });
}

// DELETE { projectId, id } — only takes back what the team added. Someone who opted out can only opt back in themselves.
export async function DELETE(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.campaigns.view", async ({ sb, projectId }) => {
    requireUuid(body.id);
    const { data, error } = await sb.from("message_optouts").delete().eq("project_id", projectId).eq("id", body.id).eq("reason", "added_by_team").select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new ApiError("invalid_state", 409, "They opted out themselves, so only they can change it.");
    return { ok: true };
  });
}
