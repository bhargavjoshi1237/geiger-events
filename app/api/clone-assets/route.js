import { NextResponse } from "next/server";

import { userClient } from "@/lib/sourcing/server";
import { extractCloneAssets } from "@/lib/events/clone_assets";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request) {
  if (!(await userClient(request))) {
    return NextResponse.json({ error: { code: "signed_out", message: "Sign in to import from a site." } }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const target = searchParams.get("url");

  const result = await extractCloneAssets(target);
  if (result.error) {
    const status = result.error.code === "bad_url" ? 400 : 502;
    return NextResponse.json({ error: result.error }, { status });
  }

  return NextResponse.json(result);
}
