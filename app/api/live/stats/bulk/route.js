import { NextResponse } from "next/server";
import { UUID } from "@/lib/messaging/guard";
import { presenceStatsByRoom } from "@/lib/live/presence";
import { userClient } from "@/lib/sourcing/server";

export async function GET(request) {
  const ids = (new URL(request.url).searchParams.get("roomIds") || "").split(",").map((s) => s.trim()).filter((s) => UUID.test(s));
  if (!ids.length) return NextResponse.json({});
  const user = await userClient(request);
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  return NextResponse.json(await presenceStatsByRoom(ids, user.sb));
}
