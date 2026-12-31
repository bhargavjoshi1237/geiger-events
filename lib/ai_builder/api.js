import { createClient } from "@/lib/supabase/client";
import { smaller } from "./picture";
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

async function gateway({ session, body, signal }) {
  const token = await signIn();
  const response = await fetch(session.gatewayUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "x-ai-session": session.token },
    body: JSON.stringify(body),
    signal,
  }).catch(() => {
    throw new StepError("offline", OFFLINE);
  });
  if (response.ok) return response;
  const { error, message, ...details } = await response.json().catch(() => ({}));
  throw new StepError(error || "unavailable", message || "AI isn't available right now. Try again in a minute.", details);
}

async function* step(request) {
  const response = await gateway(request);
  try {
    yield* readEvents(response.body);
  } catch {
    throw new StepError("dropped", "The connection dropped.");
  }
}

// Uploads a file and hands it to the chat's model. The message after it names it by the path this gives back.
async function attach({ eventId, session, file, signal }) {
  const body = await smaller(file);
  const { type, size } = body;
  const { path, uploadUrl } = await call("material", { body: { eventId, sessionId: session.sessionId, type, size } });
  const sent = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": type }, body, signal }).catch(() => null);
  if (!sent?.ok) throw new StepError("offline", "The upload didn't go through. Try again.");
  await gateway({ session, signal, body: { request_id: crypto.randomUUID(), kind: "attach", file: { path, type, name: file.name } } });
  return path;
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
  attach,
};
