"use client";

import React, { useMemo, useState } from "react";
import { Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@geiger/ui";
import { SectionCard } from "@/components/internal/shared/screen_kit";
import { currency } from "@/components/internal/screens/tickets/constants";

import { assignSections, placesText, sectionNames, sectionTickets } from "./section_tickets";
import { SectionTicketsDialog } from "./section_tickets_dialog";

const priceOf = (ticket) => (Number(ticket.price) ? currency(ticket.price) : "Free");

// One row per ticket with the sections it covers, however many sections the venue has.
// `live` is null until the seats arrive; the seat counts and the warning wait for it.
export function SectionTicketsCard({ sections, live, seating, tickets, patch }) {
  const [editing, setEditing] = useState(null);
  const view = useMemo(
    () => ({ ...sectionTickets({ sections, seats: live?.seats, paint: live?.paint, seating, tickets }), counted: Boolean(live) }),
    [sections, live, seating, tickets],
  );
  const { rows, unused, unsold, counted } = view;

  const save = async (ticket, chosen) => {
    const ok = await patch({ sectionTiers: assignSections({ sectionTiers: seating.sectionTiers, sections, ticket, chosen }) });
    if (ok) toast.success(`${ticket.name || "Untitled ticket"} now covers ${chosen.size} ${chosen.size === 1 ? "section" : "sections"}.`);
    return ok;
  };

  return (
    <SectionCard
      title="Tickets by section"
      description="The ticket, and so the price, buyers get in each part of the venue. Seats in a price level use that level instead."
      action={
        unused.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="border-border bg-transparent text-foreground hover:bg-surface-active">
                <Plus className="h-4 w-4" /> Assign Ticket
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-72 max-w-72 overflow-y-auto border-border bg-surface-subtle">
              {unused.map((ticket) => (
                <DropdownMenuItem key={ticket.id} onSelect={() => setEditing(ticket)}>
                  <span className="min-w-0 flex-1 truncate">{ticket.name || "Untitled ticket"}</span>
                  <span className="text-xs tabular-nums text-text-secondary">{priceOf(ticket)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null
      }
    >
      {tickets.length === 0 ? (
        <p className="text-sm text-text-secondary">Add tickets on the Tickets tab first, then choose their sections here.</p>
      ) : (
        <div className="space-y-4">
          {counted && unsold.length ? (
            <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0">
                {rows.length ? `Not fully on sale, because there's no ticket: ${sectionNames(unsold)}.` : "No section has a ticket yet, so buyers can't pick a seat there."}
              </span>
            </p>
          ) : null}
          {rows.length ? (
            <ul className="divide-y divide-border">
              {rows.map(({ ticket, sections: own, chairs, standing, inLevel }) => (
                <li key={ticket.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span className="truncate text-sm font-medium text-foreground">{ticket.name || "Untitled ticket"}</span>
                      <span className="shrink-0 text-sm tabular-nums text-text-secondary">{priceOf(ticket)}</span>
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{sectionNames(own)}</p>
                    <p className="mt-0.5 text-xs tabular-nums text-text-tertiary">
                      {own.length} {own.length === 1 ? "section" : "sections"}
                      {counted ? ` · ${placesText({ chairs, standing })}` : ""}
                      {inLevel ? ` · ${inLevel.toLocaleString("en-US")} of them in a price level` : ""}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Edit the sections of ${ticket.name || "this ticket"}`}
                    onClick={() => setEditing(ticket)}
                    className="shrink-0 border-border bg-transparent text-foreground hover:bg-surface-active"
                  >
                    Edit Sections
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {editing ? <SectionTicketsDialog key={editing.id} ticket={editing} view={view} onSave={save} onClose={() => setEditing(null)} /> : null}
    </SectionCard>
  );
}
