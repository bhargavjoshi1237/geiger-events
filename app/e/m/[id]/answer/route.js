import { loadSend } from "@/lib/messaging/public";

const ANSWERS = ["yes", "no", "maybe"];

// POST { answer: yes | no | maybe } from an invite's reply page. The last answer counts.
export async function POST(request, { params }) {
  const { id } = await params;
  const { answer } = await request.json().catch(() => ({}));
  if (!ANSWERS.includes(answer)) return Response.json({ error: "Pick yes, maybe or no." }, { status: 400 });
  const found = await loadSend(id);
  if (!found) return Response.json({ error: "This link isn't valid any more." }, { status: 404 });
  if (found.test) return Response.json({ ok: true, answer });
  if (!found.event || found.event.cancelled) return Response.json({ error: "This event isn't taking replies any more." }, { status: 409 });
  const { error } = await found.sb.from("message_sends").update({ response: answer, responded_at: new Date().toISOString() }).eq("id", id);
  if (error) {
    console.error("[messaging.answer]", error.message);
    return Response.json({ error: "That didn't save. Please try again." }, { status: 500 });
  }
  return Response.json({ ok: true, answer });
}
