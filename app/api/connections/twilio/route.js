import { deleteConnection, loadConnection, saveConnection, updateConnectionInfo } from "@/lib/connections/store";
import { readJson, withStaff } from "@/lib/messaging/guard";
import { cleanPhone } from "@/lib/messaging/people";
import { checkAccount } from "@/lib/messaging/twilio";
import { ACCOUNT_SID, SERVICE_SID } from "@/lib/messaging/twilio_ids";
import { ApiError } from "@/lib/staff_access/errors";

const refuse = (message) => new ApiError("invalid_request", 400, message);

// A sender is a full number or a messaging service id; anything else would fail on every message.
function sender(value, what) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (SERVICE_SID.test(text)) return text;
  const phone = cleanPhone(text);
  if (!phone) throw refuse(`The ${what} must be a phone number with its country code, or a messaging service SID.`);
  return phone;
}

const shown = (row) => ({ connection: { status: row.status, info: row.info || {}, lastError: row.last_error || "", checkedAt: row.checked_at } });

// POST { projectId, sid, token } — checks the credentials with Twilio, then keeps them encrypted.
export async function POST(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId, userId }) => {
    const sid = String(body.sid || "").trim();
    const token = String(body.token || "").trim();
    if (!ACCOUNT_SID.test(sid)) throw refuse("The Account SID starts with AC and is 34 characters long.");
    if (!/^[0-9a-f]{32}$/i.test(token)) throw refuse("The Auth Token is 32 letters and numbers.");
    const account = await checkAccount({ sid, token });
    if (!account.ok) throw refuse(account.error);
    const { data: old } = await sb.from("connections").select("info").eq("project_id", projectId).eq("kind", "twilio").maybeSingle();
    const same = old?.info?.accountEnd === sid.slice(-4) ? old.info : {};
    return shown(await saveConnection(sb, { projectId, kind: "twilio", userId, credentials: { sid, token }, info: { ...same, accountName: account.name, accountEnd: sid.slice(-4), trial: account.trial } }));
  });
}

// PATCH { projectId, smsFrom, whatsappFrom } — which numbers messages come from.
export async function PATCH(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId }) => {
    const row = await updateConnectionInfo(sb, projectId, "twilio", { smsFrom: sender(body.smsFrom, "text sender"), whatsappFrom: sender(body.whatsappFrom, "WhatsApp sender") });
    if (!row) throw new ApiError("not_found", 404, "Connect Twilio first.");
    return shown(row);
  });
}

// PUT { projectId } — asks Twilio whether the saved credentials still work.
export async function PUT(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId }) => {
    const connection = await loadConnection(sb, projectId, "twilio");
    if (!connection) throw new ApiError("not_found", 404, "Connect Twilio first.");
    const account = await checkAccount(connection.credentials);
    const { data, error } = await sb.from("connections").update({ status: account.ok ? "connected" : "error", last_error: account.ok ? null : account.error, checked_at: new Date().toISOString() }).eq("project_id", projectId).eq("kind", "twilio").select("*").single();
    if (error) throw new Error(error.message);
    return shown(data);
  });
}

export async function DELETE(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId }) => {
    await deleteConnection(sb, projectId, "twilio");
    return { ok: true };
  });
}
