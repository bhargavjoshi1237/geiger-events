"use client";

import React, { useEffect, useState } from "react";
import { Copy, Link2, Loader2, Plus, Trash2 } from "lucide-react";
import { LoadingArea } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { toast } from "sonner";

import { EventSelect } from "@/components/internal/screens/campaigns/audience_fields";
import { DataTable, EmptyState, Field, LoadError, SectionCard } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { createLink, linkStats, listLinks, removeLink } from "@/lib/supabase/advertising";
import { compactNumber, money } from "./constants";

const urlOf = (link) => `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/go/${link.code}`;
const EMPTY = { name: "", eventId: "", source: "" };

// Links to event pages that count clicks and the real orders behind them. With `campaign`, only the links of that ad campaign.
export function LinksPanel({ campaign = null, days = 0 }) {
  const { projectId } = useProject();
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const { confirm, dialog } = useConfirm();
  const campaignId = campaign?.id || null;

  useEffect(() => {
    let alive = true;
    Promise.all([listLinks(projectId), linkStats(projectId, days), listEvents(projectId)]).then(([links, stats, events]) => alive && setState(links && stats ? { links, stats, events: events || [] } : { failed: true }));
    return () => {
      alive = false;
    };
  }, [projectId, days, tick]);

  if (!state) return <LoadingArea panel label="Loading links" />;
  if (state.failed) return <LoadError what="your tracked links" onRetry={() => { setState(null); setTick((t) => t + 1); }} />;

  const links = campaignId ? state.links.filter((l) => l.ad_campaign_id === campaignId) : state.links;
  const statOf = (l) => state.stats[l.id] || {};
  const copy = (link) => navigator.clipboard.writeText(urlOf(link)).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy to the clipboard."));
  const add = async () => {
    setBusy(true);
    const saved = await createLink({ project_id: projectId, event_id: draft.eventId, ad_campaign_id: campaignId, name: (draft.name.trim() || campaign?.name || "").slice(0, 120), source: draft.source.trim().slice(0, 60), medium: campaignId ? "paid" : "" });
    setBusy(false);
    if (!saved) return toast.error("Couldn't make the link. Try again.");
    setState((s) => ({ ...s, links: [saved, ...s.links] }));
    setDraft(EMPTY);
    return copy(saved);
  };
  const remove = async (link) => {
    if (!(await confirm({ title: "Delete this link?", description: "Anyone who still opens it lands on the public directory instead of your event, and its figures leave this screen.", action: "Delete", destructive: true }))) return;
    if (await removeLink(link.id)) setState((s) => ({ ...s, links: s.links.filter((l) => l.id !== link.id) }));
    else toast.error("Couldn't delete the link. Try again.");
  };

  return (
    <SectionCard title="Tracked links" description="Use one per ad or place. An order counts when the buyer starts it in the same visit as the click. Refunds and cancellations are taken off.">
      <div className="space-y-4">
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_10rem_auto]">
          <Field label="Event"><EventSelect value={draft.eventId} events={state.events} onChange={(eventId) => setDraft((d) => ({ ...d, eventId: eventId || "" }))} none="Choose an event" /></Field>
          <Field label="Name"><Input value={draft.name} maxLength={120} placeholder={campaign?.name || "e.g. June newsletter"} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className="bg-surface-card" /></Field>
          <Field label="Where it runs"><Input value={draft.source} maxLength={60} placeholder="instagram" onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value }))} className="bg-surface-card" /></Field>
          <Button disabled={busy || !draft.eventId} onClick={add}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Make Link</Button>
        </div>
        <DataTable
          data={links}
          getRowKey={(l) => l.id}
          columns={[
            { key: "name", header: "Link", render: (l) => <div className="min-w-0"><p className="truncate font-medium text-foreground">{l.name || "Untitled"}</p><p className="truncate text-xs text-text-secondary">{[state.events.find((e) => e.id === l.event_id)?.name, l.source].filter(Boolean).join(" · ")}</p></div> },
            { key: "clicks", header: "Clicks", align: "right", className: "text-right tabular-nums text-text-secondary", render: (l) => compactNumber(statOf(l).clicks) },
            { key: "orders", header: "Orders", align: "right", className: "text-right tabular-nums text-text-secondary", render: (l) => compactNumber(statOf(l).orders) },
            { key: "signups", header: "Sign-ups", align: "right", className: "text-right tabular-nums text-text-secondary", render: (l) => compactNumber(statOf(l).registrations) },
            { key: "revenue", header: "Sales", align: "right", className: "text-right tabular-nums text-text-secondary", render: (l) => money(statOf(l).revenue, statOf(l).currency) },
            { key: "actions", header: "", align: "right", render: (l) => <div className="flex justify-end"><Button size="icon-sm" variant="ghost" aria-label={`Copy ${l.name || "link"}`} onClick={() => copy(l)}><Copy className="h-4 w-4" /></Button><Button size="icon-sm" variant="ghost" aria-label={`Delete ${l.name || "link"}`} onClick={() => remove(l)}><Trash2 className="h-4 w-4" /></Button></div> },
          ]}
          empty={<EmptyState icon={Link2} title="No tracked links yet" description="Make one, then use it in your ad instead of the event's own address." />}
        />
      </div>
      {dialog}
    </SectionCard>
  );
}
