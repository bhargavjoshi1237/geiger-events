import { PAYOUT_ERRORS } from "@/lib/conference/affiliate_money";
import { emailPayout } from "@/lib/conference/affiliate_server";
import { rows } from "@/lib/conference/db";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// POST { projectId, action, … }: approves commissions and records payouts. The database checks every row belongs to the project.
export async function POST(request) {
  const body = await readJson(request);
  return withStaff(request, requireUuid(body.projectId, "project"), "affiliates.manage", async ({ sb, projectId, userId }) => {
    const run = async (name, args) => {
      const result = await rows(sb.rpc(name, args), name);
      if (result?.error) throw new ApiError("not_done", 409, PAYOUT_ERRORS[result.error] || "That couldn't be done. Reload the page.");
      return result;
    };
    if (["approve", "reverse", "restore"].includes(body.action)) {
      const ids = (Array.isArray(body.ids) ? body.ids : []).slice(0, 1000).map((id) => requireUuid(id, "commission"));
      return { changed: Number(await run("review_affiliate_commissions", { p_project: projectId, p_ids: ids, p_action: body.action, p_actor: userId })) || 0 };
    }
    if (body.action === "payout") {
      return { payout: await run("create_affiliate_payout", { p_project: projectId, p_affiliate: requireUuid(body.affiliateId, "affiliate"), p_currency: text(body.currency, 3), p_method: text(body.method, 60), p_reference: text(body.reference, 200), p_notes: text(body.notes, 1000), p_actor: userId }) };
    }
    if (["sent", "failed", "removed"].includes(body.action)) {
      const id = requireUuid(body.id, "payout");
      const payout = await run("set_affiliate_payout", { p_project: projectId, p_payout: id, p_state: body.action });
      const mail = body.action === "sent" && body.email !== false ? await emailPayout(sb, id, request).catch((error) => {
        console.error("[affiliates.payout.email]", error);
        return { error: "The email couldn't be sent." };
      }) : null;
      return { payout, emailed: mail?.sent === true, emailError: mail?.error || "" };
    }
    if (body.action === "details") {
      const patch = { method: text(body.method, 60) || "manual", reference: text(body.reference, 200) };
      const done = await rows(sb.from("affiliate_payouts").update(patch).eq("id", requireUuid(body.id, "payout")).eq("project_id", projectId).is("deleted_at", null).select("id"), "payout");
      if (!done.length) throw new ApiError("not_found", 404, PAYOUT_ERRORS.not_found);
      return { saved: true };
    }
    if (body.action === "tiers") {
      const program = requireUuid(body.programId, "program");
      const found = await rows(sb.from("affiliate_programs").select("id").eq("id", program).eq("project_id", projectId), "program");
      if (!found.length) throw new ApiError("not_found", 404, PAYOUT_ERRORS.not_found);
      return { moved: Number(await run("refresh_affiliate_tiers", { p_program: program })) || 0 };
    }
    throw new ApiError("invalid_request", 400, "That action doesn't exist.");
  });
}
