"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink, Printer } from "lucide-react";

import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { qrTicketSvg } from "@/lib/passes/qr_core";
import { copyText } from "./event_link_card";

const escapeHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function printPoster(event, svg) {
  const win = window.open("", "_blank");
  if (!win) return toast.error("Allow pop-ups to open the poster.");
  win.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(event.name)}: self check-in</title><style>` +
      "@page{size:A4;margin:18mm}body{margin:0;font-family:system-ui,sans-serif;text-align:center;color:#111;background:#fff}h1{font-size:44px;margin:14mm 0 4mm}h2{font-size:22px;font-weight:500;margin:0;color:#444}p{font-size:20px;margin:10mm auto 0;max-width:140mm;line-height:1.5}svg{width:110mm;height:110mm;margin-top:14mm}" +
      `</style></head><body><h1>Check yourself in</h1><h2>${escapeHtml(event.name)}</h2>${svg}<p>Scan this with your phone's camera, then scan the QR code on your own ticket.</p><script>window.onload=function(){window.print()}</script></body></html>`,
  );
  win.document.close();
}

// The entrance poster for one event: its code opens the page where guests check in with their own ticket.
export function SelfPoster({ event }) {
  const [poster, setPoster] = useState(null);

  useEffect(() => {
    let alive = true;
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/checkin/self/poster`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: event.id }),
    })
      .then((res) => res.json())
      .catch(() => null)
      .then((data) => alive && setPoster({ id: event.id, url: data?.url || "", error: data?.error || "Couldn't load the poster. Please try again." }));
    return () => {
      alive = false;
    };
  }, [event.id]);

  const url = poster?.id === event.id ? poster.url : "";
  const svg = useMemo(() => (url ? qrTicketSvg({ payload: url, errorCorrection: "M", size: 168 }) : ""), [url]);

  if (poster?.id !== event.id) return <LogoLoading size={36} label="Loading the poster" />;
  if (!url) return <p className="text-sm text-text-secondary">{poster.error}</p>;
  return (
    <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
      <div className="shrink-0 rounded-lg border border-border bg-white p-2 [&>svg]:block" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="min-w-0 space-y-3">
        <p className="text-sm text-text-secondary">
          Put this poster at the entrance. The page only opens from its code, so guests can&apos;t check in before they arrive unless someone shares the link.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="border-border bg-transparent" onClick={() => printPoster(event, svg)}>
            <Printer className="h-4 w-4" /> Print poster
          </Button>
          <Button variant="outline" className="border-border bg-transparent" onClick={() => copyText(url)}>
            <Copy className="h-4 w-4" /> Copy link
          </Button>
          <Button asChild variant="outline" className="border-border bg-transparent">
            <a href={url} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" /> Open page
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}

export default SelfPoster;
