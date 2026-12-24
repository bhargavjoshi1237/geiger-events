"use client";

import React, { useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { Button } from "@geiger/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { toast } from "sonner";

import { formatDateTime } from "@/components/internal/screens/campaigns/constants";
import { FieldSection } from "@/components/internal/shared/records/record_fields";
import { c } from "@/components/internal/shared/records/builders";
import { Field, SectionCard, StatusPill } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { callJson } from "@/lib/messaging/post_json";
import { liveCampaign, noteStatus, platformCampaigns } from "@/lib/supabase/advertising";
import { AD_PLATFORMS, compactNumber, ctr, LIVE_STATUS_MAP, money } from "./constants";

const NONE = "none";
const known = (platform) => AD_PLATFORMS.some((p) => p.value === platform);

// Which campaign in the connected account this record, or budget, stands for.
export function PlatformCampaignSelect({ platform, value, onChange, none, hint }) {
  const own = platformCampaigns(platform);
  if (!known(platform)) return null;
  return (
    <Field label="Campaign in the account" hint={own.length ? hint : "Connect the account under Connections to pick one."}>
      <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)} disabled={!own.length && !value}>
        <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{none}</SelectItem>
          {value && !own.some((x) => x.external_id === value) ? <SelectItem value={value}>No longer in the account</SelectItem> : null}
          {own.map((x) => <SelectItem key={x.external_id} value={x.external_id}>{x.name || x.external_id}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}

const Figure = ({ label, value }) => <div><p className="text-xs text-text-secondary">{label}</p><p className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{value}</p></div>;

// What the platform reports, with pause and resume. Without a connection, the numbers are the organizer's own notes.
export function PlatformPanel({ record, patch }) {
  const { projectId } = useProject();
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  const live = liveCampaign(record);
  const platform = AD_PLATFORMS.find((p) => p.value === record.config.platform);
  const status = live?.status;

  const set = async (next) => {
    if (next === "active" && !(await confirm({ title: "Resume this campaign?", description: `It starts spending again in your ${platform.label} account.`, action: "Resume" }))) return;
    setBusy(true);
    const res = await callJson("/api/advertising/status", { body: { projectId, platform: live.platform, externalId: live.external_id, status: next } });
    if (!res.error) noteStatus(live, next);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    return toast.success(next === "active" ? "Resumed." : "Paused.");
  };

  return (
    <div className="space-y-6">
      {platform ? <PlatformCampaignSelect platform={platform.value} value={record.config.externalId} onChange={(externalId) => patch({ config: { ...record.config, externalId } })} none="Not linked" /> : null}
      {live ? (
        <SectionCard title={live.name || "Campaign"} description={`Read ${formatDateTime(live.synced_at)}.${live.note ? ` ${live.note}.` : ""}`} action={<StatusPill status={status} map={LIVE_STATUS_MAP} />}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Figure label="Spend" value={money(live.figures.spend, live.currency)} />
            <Figure label="Shown" value={compactNumber(live.figures.impressions)} />
            <Figure label="Clicks" value={`${compactNumber(live.figures.clicks)} (${ctr(live.figures.impressions, live.figures.clicks)})`} />
            <Figure label={`Purchases, says ${platform.label}`} value={compactNumber(live.figures.conversions)} />
          </div>
          {["active", "paused"].includes(status) ? (
            <Button className="mt-5" variant="outline" disabled={busy} onClick={() => set(status === "active" ? "paused" : "active")}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : status === "active" ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} {status === "active" ? "Pause Campaign" : "Resume Campaign"}
            </Button>
          ) : null}
        </SectionCard>
      ) : (
        <FieldSection title="Your own numbers" description="Typed in by hand, because this campaign isn't linked to a connected account." values={record} onPatch={patch} fields={["spend", "impressions", "clicks", "conversions"].map((key) => c(key, { spend: "Spend", impressions: "Times shown", clicks: "Clicks", conversions: "Purchases" }[key], "number"))} />
      )}
      {dialog}
    </div>
  );
}
