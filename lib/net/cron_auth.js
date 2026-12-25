import { safeEqual } from "@/lib/api_webhooks/crypto";

// Guard for scheduled routes: the caller sends `Authorization: Bearer <CRON_SECRET>`.
export async function withCronAuth(request, work) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ ok: false, error: "CRON_SECRET is not set." }, { status: 503 });
  if (!safeEqual(request.headers.get("authorization") || "", `Bearer ${secret}`)) {
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  const result = await work();
  return Response.json(result, { status: result?.ok === false ? 500 : 200, headers: { "Cache-Control": "no-store" } });
}
