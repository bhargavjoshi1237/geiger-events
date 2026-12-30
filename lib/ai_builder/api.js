import { createClient } from "@/lib/supabase/client";
import { readEvents } from "./stream";
import { StepError } from "./runner";

// The builder's calls: our own routes for sessions, tools and undo, and the AI gateway for replies.

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const OFFLINE = "Couldn't reach the server. Check your connection and try again.";

async function signIn() {
  const { data } = await createClient().auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new StepError("signed_out", "Sign in again to keep going.");
  return token;
}

async function call(path, { method = "POST", body } = {}) {
  const token = await signIn();
  const response = await fetch(`${BASE}/api/agent/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => {
    throw new StepError("offline", OFFLINE);
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new StepError(data?.code || "unavailable", data?.error || "Something went wrong. Try again.");
  return data;
}

async function* step({ session, body, signal }) {
  const token = await signIn();
  const response = await fetch(session.gatewayUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "x-ai-session": session.token },
    body: JSON.stringify(body),
    signal,
  }).catch(() => {
    throw new StepError("offline", OFFLINE);
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("text/event-stream")) {
    const { error, message, ...details } = await response.json().catch(() => ({}));
    throw new StepError(error || "unavailable", message || "AI isn't available right now. Try again in a minute.", details);
  }
  try {
    yield* readEvents(response.body);
  } catch {
    throw new StepError("dropped", "The connection dropped.");
  }
}

async function upload({ eventId, sessionId, file }) {
  const { path, uploadUrl } = await call("material", { body: { eventId, sessionId, name: file.name, type: file.type, size: file.size } });
  const sent = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file }).catch(() => null);
  if (!sent?.ok) throw new StepError("offline", `Couldn't upload ${file.name}. Try again.`);
  return { path, type: file.type };
}

export const builderApi = {
  open: (body) => call("session", { body }),
  tool: (body) => call("tool", { body }),
  undo: (body) => call("undo", { body }),
  version: (body) => call("version", { body }),
  chats: (eventId) => call(`chats?eventId=${encodeURIComponent(eventId)}`, { method: "GET" }),
  manage: (body) => call("chats", { body }),
  status: (projectId) => call(`status?projectId=${encodeURIComponent(projectId)}`, { method: "GET" }),
  step,
  upload,
};
