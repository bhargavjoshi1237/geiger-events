import { NextResponse } from "next/server";

import { MAX_ASSET_BYTES, fetchUpstream } from "@/lib/clip/fetch";
import { rewriteStylesheet } from "@/lib/clip/rewrite";
import { normalizeUrl } from "@/lib/net/url_safety";
import { userClient } from "@/lib/sourcing/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const ALLOWED = [
  "text/css",
  "image/",
  "font/",
  "application/font",
  "application/x-font",
  "video/",
  "audio/",
];

function isAllowed(type) {
  const t = (type || "").toLowerCase();
  if (!t) return true; // servers that omit it are usually serving fonts
  return ALLOWED.some((prefix) => t.startsWith(prefix));
}

export async function GET(request) {
  if (!(await userClient(request))) return new NextResponse(null, { status: 401 });
  const { searchParams } = new URL(request.url);
  const target = normalizeUrl(searchParams.get("url"));

  if (!target) return new NextResponse(null, { status: 400 });

  let res;
  try {
    res = await fetchUpstream(target.toString(), { referer: target.origin, maxBytes: MAX_ASSET_BYTES });
  } catch {
    return new NextResponse(null, { status: 504 });
  }

  if (!res.ok) return new NextResponse(null, { status: res.status });

  const type = res.contentType.split(";")[0].trim();
  if (!isAllowed(type)) return new NextResponse(null, { status: 415 });

  const headers = {
    "content-type": type || "application/octet-stream",
    "cache-control": "private, max-age=300",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    // An SVG opened on its own would otherwise run its scripts on our origin.
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
  };

  if (type === "text/css") {
    const css = rewriteStylesheet(new TextDecoder("utf-8").decode(res.bytes), res.url);
    return new NextResponse(css, { status: 200, headers });
  }

  return new NextResponse(res.bytes, { status: 200, headers });
}
