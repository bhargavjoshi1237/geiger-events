import { NextResponse } from "next/server";
import { roomPresenceStats } from "@/lib/live/presence";
import { userClient } from "@/lib/sourcing/server";

export async function GET(request) {
  const roomId = new URL(request.url).searchParams.get("roomId");
  if (!roomId) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  if (!(await userClient(request))) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  return NextResponse.json(await roomPresenceStats(roomId));
}
