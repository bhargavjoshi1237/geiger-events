import { loadConnection } from "@/lib/connections/store";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { adminClient } from "@/lib/supabase/admin";

import { UUID } from "./guard.js";
import { isFromTwilio } from "./twilio.js";

// Checks that a call really comes from the project's own Twilio account. Returns { sb, projectId, fields } or a Response.
export async function readTwilioCall(request, path) {
  const projectId = new URL(request.url).searchParams.get("p");
  const sb = adminClient();
  if (!sb || !UUID.test(String(projectId || ""))) return new Response("Not found", { status: 404 });
  const text = await request.text();
  if (text.length > 64_000) return new Response("Too large", { status: 413 });
  const fields = Object.fromEntries(new URLSearchParams(text));
  const connection = await loadConnection(sb, projectId, "twilio").catch(() => null);
  if (!connection) return new Response("Not found", { status: 404 });
  // Twilio signs the public address it was given, not the one this server sees behind its proxy.
  const url = `${guestBaseUrl(request)}${path}?p=${projectId}`;
  if (!isFromTwilio(connection.credentials.token, url, fields, request.headers.get("x-twilio-signature"))) return new Response("Invalid signature", { status: 403 });
  return { sb, projectId, fields };
}
