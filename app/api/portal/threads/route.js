import { NextResponse } from "next/server";
import { getSessionMember } from "@/lib/portal/session";
import { listMemberThreads, createThread } from "@/lib/portal/support";

export async function GET() {
  const member = await getSessionMember();
  if (!member) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const threads = await listMemberThreads(member.id);
  return NextResponse.json({ threads });
}

export async function POST(request) {
  const member = await getSessionMember();
  if (!member) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const { subject, body, orderId } = await request.json().catch(() => ({}));
  if (!body || !String(body).trim()) {
    return NextResponse.json({ error: "Write a message first." }, { status: 400 });
  }
  const thread = await createThread({
    memberId: member.id,
    email: member.email,
    name: member.name,
    subject,
    body,
    orderId: orderId || null,
  });
  if (!thread) {
    return NextResponse.json({ error: "Couldn't open the thread." }, { status: 500 });
  }
  if (thread.error) return NextResponse.json({ error: thread.error }, { status: 409 });
  return NextResponse.json({ thread });
}
