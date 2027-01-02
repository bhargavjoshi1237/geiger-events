import { loadSend } from "@/lib/messaging/public";
import { messageUrl } from "@/lib/messaging/links";
import { guestBaseUrl } from "@/lib/guest_emails/runner";

// The unsubscribe button mail apps show themselves (RFC 8058): one POST, no page, no questions.
export async function POST(_request, { params }) {
  const { id } = await params;
  const found = await loadSend(id);
  if (!found) return new Response("Not found", { status: 404 });
  if (found.test) return new Response("OK");
  const { data, error } = await found.sb.rpc("message_opt_out", { p_send: id, p_reason: "unsubscribed" });
  if (error || !data) {
    console.error("[messaging.oneClick]", error?.message);
    return new Response("Try again", { status: 500 });
  }
  return new Response("OK");
}

// Opened as a page instead: ask first, because link scanners open links too.
export async function GET(request, { params }) {
  const { id } = await params;
  return Response.redirect(messageUrl(guestBaseUrl(request), encodeURIComponent(id), "unsubscribe"), 302);
}
