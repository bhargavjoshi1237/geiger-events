import { openSecret, sealSecret } from "./secrets.js";

// A project's outside accounts. events.connections holds what the screen may show; the credentials sit encrypted in
// events.connection_secrets, which no browser role can read. Server only: every call takes the service-role client.

export const CONNECTION_KINDS = ["twilio", "meta_ads", "google_ads", "assemblyai"];

function must({ data, error }, label) {
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

export async function saveConnection(sb, { projectId, kind, info, credentials, userId = null }) {
  const now = new Date().toISOString();
  must(
    await sb.from("connection_secrets").upsert({ project_id: projectId, kind, ciphertext: sealSecret(credentials, { projectId, kind }), updated_at: now }, { onConflict: "project_id,kind" }),
    "connection_secrets",
  );
  return must(
    await sb.from("connections")
      .upsert({ project_id: projectId, kind, info, status: "connected", last_error: null, checked_at: now, created_by: userId, updated_at: now }, { onConflict: "project_id,kind" })
      .select("*").single(),
    "connections",
  );
}

// { info, credentials } or null when the project hasn't connected this account.
export async function loadConnection(sb, projectId, kind) {
  const [row, secret] = await Promise.all([
    sb.from("connections").select("id,info,status").eq("project_id", projectId).eq("kind", kind).maybeSingle(),
    sb.from("connection_secrets").select("ciphertext").eq("project_id", projectId).eq("kind", kind).maybeSingle(),
  ]);
  const connection = must(row, "connections");
  const sealed = must(secret, "connection_secrets");
  if (!connection || !sealed) return null;
  return { id: connection.id, status: connection.status, info: connection.info || {}, credentials: openSecret(sealed.ciphertext, { projectId, kind }) };
}

export async function updateConnectionInfo(sb, projectId, kind, patch) {
  const row = must(await sb.from("connections").select("info").eq("project_id", projectId).eq("kind", kind).maybeSingle(), "connections");
  if (!row) return null;
  return must(
    await sb.from("connections").update({ info: { ...row.info, ...patch }, updated_at: new Date().toISOString() }).eq("project_id", projectId).eq("kind", kind).select("*").single(),
    "connections",
  );
}

export async function noteConnection(sb, projectId, kind, { ok, error = null }) {
  const { error: failed } = await sb.from("connections")
    .update({ status: ok ? "connected" : "error", last_error: ok ? null : String(error || "It didn't answer.").slice(0, 300), checked_at: new Date().toISOString() })
    .eq("project_id", projectId).eq("kind", kind);
  if (failed) console.error("[connections.note]", failed.message);
}

export async function deleteConnection(sb, projectId, kind) {
  must(await sb.from("connection_secrets").delete().eq("project_id", projectId).eq("kind", kind), "connection_secrets");
  must(await sb.from("connections").delete().eq("project_id", projectId).eq("kind", kind), "connections");
}
