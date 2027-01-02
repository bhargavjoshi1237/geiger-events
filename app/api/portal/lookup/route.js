import { NextResponse } from "next/server";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { adminClient } from "@/lib/supabase/admin";

export async function POST(request) {
  const { email } = await request.json().catch(() => ({}));
  const clean = String(email || "").trim().toLowerCase();
  if (!clean || !clean.includes("@")) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  const sb = adminClient();
  if (!sb) return NextResponse.json({ exists: false, hasPassword: false });
  if (!(await underLimit(sb, `portal-lookup:${callerKey(request)}`, 60, 600))) {
    return NextResponse.json({ error: "Too many tries. Wait ten minutes and try again." }, { status: 429 });
  }
  const { data } = await sb
    .from("portal_members")
    .select("id, password_hash")
    .eq("email", clean)
    .maybeSingle();
  return NextResponse.json({
    exists: Boolean(data),
    hasPassword: Boolean(data?.password_hash),
  });
}
