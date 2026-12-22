import { NextResponse } from "next/server";
import { presenceStatsByRoom } from "@/lib/live/presence";
import { userClient } from "@/lib/sourcing/server";

export async function GET(request) {
  const raw = new URL(request.url).searchParams.get("roomIds") || "";
  const ids = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return NextResponse.json({});
  if (!(await userClient(request))) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  return NextResponse.json(await presenceStatsByRoom(ids));
}
