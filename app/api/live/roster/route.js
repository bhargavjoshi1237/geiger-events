import { NextResponse } from "next/server";
import { listEntitledMembers } from "@/lib/live/roster";
import { userClient } from "@/lib/sourcing/server";

export async function GET(request) {
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const user = await userClient(request);
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  // Sessions on a published board are publicly readable, so seeing the row doesn't make the caller part of the team.
  const { data: session } = await user.sb.from("conference_records").select("project_id").eq("id", sessionId).maybeSingle();
  const { data: allowed } = session
    ? await user.sb.rpc("can_access_project", { target: session.project_id })
    : { data: false };
  if (allowed !== true) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ members: await listEntitledMembers(sessionId) });
}
