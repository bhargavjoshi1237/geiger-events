"use client";

import React from "react";

import { priceText } from "@/lib/events/reuse/plan";

const longDate = (date) => {
  const [y, m, d] = String(date || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};

function Fact({ label, value, detail }) {
  return (
    <div className="py-4">
      <p className="text-sm text-text-secondary">{label}</p>
      <p className="mt-1 text-xl font-semibold text-foreground">{value}</p>
      {detail ? <p className="mt-1 text-sm text-text-secondary">{detail}</p> : null}
    </div>
  );
}

// The three things buyers act on, in large type, read from the event itself so they always show what will be published.
export function KeyFacts({ event }) {
  const tickets = Array.isArray(event.tickets) ? event.tickets : [];
  const currency = event.payments?.currency;
  return (
    <div className="divide-y divide-border">
      <Fact
        label="Date and time"
        value={longDate(event.date) || "No date yet"}
        detail={[event.time ? `Starts ${event.time}` : "No start time yet", event.timezone].filter(Boolean).join(" · ")}
      />
      <Fact
        label="Venue"
        value={event.venue || (event.type === "Online" ? "Online" : "No venue yet")}
        detail={[event.address, event.city].filter(Boolean).join(", ")}
      />
      <div className="py-4">
        <p className="text-sm text-text-secondary">Tickets</p>
        {tickets.length ? (
          <ul className="mt-1 space-y-2">
            {tickets.map((ticket) => (
              <li key={ticket.id} className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 break-words text-base text-foreground">{ticket.name}</span>
                <span className="shrink-0 text-right">
                  <span className="text-xl font-semibold tabular-nums text-foreground">
                    {Number(ticket.price) > 0 ? priceText(ticket.price, currency) : "Free"}
                  </span>
                  <span className="ml-3 text-sm text-text-secondary">
                    {Number(ticket.qty) > 0 ? `${Number(ticket.qty).toLocaleString("en-US")} places` : "No limit"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xl font-semibold text-foreground">No tickets yet</p>
        )}
      </div>
    </div>
  );
}
