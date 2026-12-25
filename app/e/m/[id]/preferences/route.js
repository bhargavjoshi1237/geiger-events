import { loadSend } from "@/lib/messaging/public";

// POST { optOut: boolean } from the unsubscribe page.
export async function POST(request, { params }) {
  const { id } = await params;
  const found = await loadSend(id);
  if (!found) return Response.json({ error: "This link isn't valid any more." }, { status: 404 });
  if (found.test) return Response.json({ ok: true, optedOut: false, test: true });
  const { optOut } = await request.json().catch(() => ({}));
  const { data, error } = optOut === false
    ? await found.sb.rpc("message_opt_in", { p_send: id })
    : await found.sb.rpc("message_opt_out", { p_send: id, p_reason: "unsubscribed" });
  if (error) {
    console.error("[messaging.preferences]", error.message);
    return Response.json({ error: "That didn't save. Please try again." }, { status: 500 });
  }
  return Response.json({ ok: Boolean(data), optedOut: optOut !== false });
}
