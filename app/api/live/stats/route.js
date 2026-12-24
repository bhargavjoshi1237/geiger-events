import { NextResponse } from "next/server";
import { UUID } from "@/lib/messaging/guard";
import { roomPresenceStats } from "@/lib/live/presence";
import { userClient } from "@/lib/sourcing/server";

export async function GET(request) {
  const roomId = new URL(request.url).searchParams.get("roomId") || "";
  if (!UUID.test(roomId)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const user = await userClient(request);
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  return NextResponse.json(await roomPresenceStats(roomId, user.sb));
}
