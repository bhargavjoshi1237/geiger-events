import { NextResponse } from "next/server";
import { callerKey, countWrongTry, triesUsedUp } from "@/lib/net/public_limit";
import { adminClient } from "@/lib/supabase/admin";
import {
  SESSION_COOKIE,
  verifyPassword,
  randomToken,
  sessionCookieOptions,
  wantsTokenInBody,
} from "@/lib/portal/session";

const SESSION_DAYS = 30;

export async function POST(request) {
  const { email, password } = await request.json().catch(() => ({}));
  const clean = String(email || "").trim().toLowerCase();
  if (!clean || !password) {
    return NextResponse.json(
      { error: "Email and password are required." },
      { status: 400 },
    );
  }
  const sb = adminClient();
  if (!sb) return NextResponse.json({ error: "Unavailable." }, { status: 503 });

  const caller = callerKey(request);
  const tries = [[`portal-login:${clean.slice(0, 254)}:${caller}`, 10, 600], [`portal-login:${caller}`, 60, 600]];
  if (await triesUsedUp(sb, tries)) {
    return NextResponse.json({ error: "Too many tries. Wait ten minutes and try again." }, { status: 429 });
  }

  const { data: member } = await sb
    .from("portal_members")
    .select("id, password_hash")
    .eq("email", clean)
    .maybeSingle();
  if (
    !member ||
    !member.password_hash ||
    !verifyPassword(password, member.password_hash)
  ) {
    await countWrongTry(sb, tries);
    return NextResponse.json(
      { error: "Incorrect email or password." },
      { status: 401 },
    );
  }

  const { token, tokenHash } = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await sb
    .from("portal_sessions")
    .insert({ member_id: member.id, token_hash: tokenHash, expires_at: expires });

  const res = NextResponse.json(
    (await wantsTokenInBody()) ? { ok: true, token, expiresAt: expires } : { ok: true },
  );
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_DAYS * 86400));
  return res;
}
