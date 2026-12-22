import { NextResponse } from "next/server";

import { MAX_PAGE_BYTES, fetchUpstream } from "@/lib/clip/fetch";
import { rewriteDocument } from "@/lib/clip/rewrite";
import { normalizeUrl } from "@/lib/net/url_safety";
import { userClient } from "@/lib/sourcing/server";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request) {
  if (!(await userClient(request))) {
    return NextResponse.json({ error: { code: "signed_out", message: "Sign in to clip from a site." } }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const target = normalizeUrl(searchParams.get("url"));

  if (!target) {
    return NextResponse.json(
      { error: { code: "bad_url", message: "That doesn't look like a public web address." } },
      { status: 400 },
    );
  }

  let res;
  try {
    res = await fetchUpstream(target.toString(), { maxBytes: MAX_PAGE_BYTES });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "unreachable", message: err?.message || "Couldn't reach that site." } },
      { status: 504 },
    );
  }

  if (!res.ok) {
    return NextResponse.json(
      {
        error: {
          code: "http_error",
          message: `That site responded with ${res.status}.`,
        },
      },
      { status: 502 },
    );
  }

  if (!res.contentType.includes("html")) {
    return NextResponse.json(
      {
        error: {
          code: "not_html",
          message: "That URL isn't a web page — point it at a page you can open in a browser.",
        },
      },
      { status: 415 },
    );
  }

  const finalUrl = res.url;
  const html = rewriteDocument(new TextDecoder("utf-8").decode(res.bytes), finalUrl);

  return new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy":
        "sandbox allow-same-origin; frame-ancestors 'self'; script-src 'none'; object-src 'none'; form-action 'none'",
      "x-ev-clip-source": finalUrl,
      "cache-control": "private, max-age=60",
      "referrer-policy": "no-referrer",
    },
  });
}
