"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui";
import { SearchInput } from "@/components/internal/shared/screen_kit";

import { placesText } from "./section_tickets";

// The sections in three groups, by what they sold when the dialog opened, so nothing jumps around as they're ticked.
function groupsFor(ticket, { sections, ticketOf }) {
  const mine = [];
  const none = [];
  const others = [];
  for (const section of sections) {
    const current = ticketOf(section);
    (current === null ? none : String(current.id) === String(ticket.id) ? mine : others).push({ section, current });
  }
  return [
    { key: "mine", title: "In this ticket", items: mine },
    { key: "none", title: "No ticket yet", items: none },
    { key: "others", title: "In another ticket", items: others },
  ];
}

// Chooses every section one ticket covers, saved together.
export function SectionTicketsDialog({ ticket, view, onSave, onClose }) {
  const [groups] = useState(() => groupsFor(ticket, view));
  const [chosen, setChosen] = useState(() => new Set(groups[0].items.map(({ section }) => section.id)));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const text = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({ ...group, items: group.items.filter(({ section }) => !text || String(section.name || "").toLowerCase().includes(text)) }))
    .filter((group) => group.items.length);
  const unchanged = chosen.size === groups[0].items.length && groups[0].items.every(({ section }) => chosen.has(section.id));
  const moving = groups[2].items.filter(({ section }) => chosen.has(section.id)).length;

  const set = (items, on) =>
    setChosen((prev) => {
      const next = new Set(prev);
      for (const { section } of items) {
        if (on) next.add(section.id);
        else next.delete(section.id);
      }
      return next;
    });

  const submit = async () => {
    setBusy(true);
    const ok = await onSave(ticket, chosen);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">Sections for {ticket.name || "Untitled ticket"}</DialogTitle>
          <DialogDescription>Each section sells one ticket, so choosing one here takes it off the ticket it has now.</DialogDescription>
        </DialogHeader>
        <SearchInput expanded value={query} onChange={setQuery} placeholder="Find a section" />
        <div className="max-h-[45dvh] space-y-4 overflow-y-auto overscroll-contain rounded-lg border border-border p-1.5">
          {shown.map((group) => {
            const all = group.items.every(({ section }) => chosen.has(section.id));
            return (
              <div key={group.key} role="group" aria-label={group.title}>
                <div className="flex items-center justify-between gap-3 px-2 py-1">
                  <p className="text-xs font-medium text-text-secondary">{group.title}</p>
                  <Button size="xs" variant="ghost" onClick={() => set(group.items, !all)} aria-label={`${all ? "Clear" : "Choose all"}: ${group.title}`} className="text-text-secondary hover:text-foreground">
                    {all ? "Clear" : "Choose All"}
                  </Button>
                </div>
                {group.items.map(({ section, current }) => (
                  <label key={section.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-surface-active">
                    <Checkbox checked={chosen.has(section.id)} onCheckedChange={(on) => set([{ section }], on === true)} />
                    <span className="min-w-0 flex-1 truncate">{section.name || "Section"}</span>
                    <span className="max-w-[55%] shrink-0 truncate text-xs tabular-nums text-text-tertiary">
                      {[group.key === "others" ? current.name || "Untitled ticket" : "", view.counted ? placesText(view.placesOf(section) || {}) : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </label>
                ))}
              </div>
            );
          })}
          {!shown.length ? <p className="px-2 py-6 text-center text-sm text-text-secondary">No section has that name.</p> : null}
        </div>
        <p aria-live="polite" className="text-xs tabular-nums text-text-secondary">
          {chosen.size} {chosen.size === 1 ? "section" : "sections"} chosen
          {moving ? `, ${moving} from another ticket` : ""}
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={busy || unchanged} className="bg-primary text-primary-foreground hover:bg-primary/90">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
