"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";

import { RoomOffers } from "@/components/conference_public/room_offers";
import { portalFetch } from "@/lib/portal/portal_fetch";
import { fmtDateTime } from "./portal_kit";

const OVER = ["On demand", "Replay"];

// Rooms or films from the member's events that are sold on their own and not open to them yet. Nothing shows when there are none.
export function ForSale({ live = false }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let alive = true;
    portalFetch("/api/portal/for-sale")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setItems(d.items || []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const shown = items.filter((i) => OVER.includes(i.state) !== live);
  if (!shown.length) return null;

  // The payment page brings them back to the event's Watch page, which opens it.
  const pay = async (item, kind) => {
    setBusy(`${item.id}:${kind}`);
    const res = await portalFetch(`/e/${item.eventId}/watch/room`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId: item.id, action: kind, shown: item.sale[kind].amount }) })
      .then((r) => r.json())
      .catch(() => ({ error: "Couldn't reach the server. Check your connection and try again." }));
    if (res.url) return window.location.assign(res.url);
    setBusy("");
    toast.error(res.error || "That didn't work. Try again.");
  };
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold text-foreground">Buy or rent</h2>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
        {shown.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-4 p-4">
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-semibold text-foreground">{i.name}</p>
              <p className="text-xs text-text-secondary">{[i.label, i.by, live && i.startsAt ? fmtDateTime(i.startsAt) : "", i.duration, i.eventName].filter(Boolean).join(" · ")}</p>
            </div>
            <RoomOffers sale={i.sale} busy={busy.startsWith(`${i.id}:`) ? busy.slice(i.id.length + 1) : ""} disabled={Boolean(busy)} onPay={(kind) => pay(i, kind)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
