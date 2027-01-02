"use client";

import React, { useEffect, useState } from "react";
import { LoadingArea } from "@geiger/ui";

import { Field, LoadError, SectionCard, SettingRow, SettingsList, StatsBar } from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { useProject } from "@/context/project-context";
import { messageTotals } from "@/lib/supabase/message_sends";
import { CampaignSettingsScreen } from "./campaigns_kit";
import { OptoutsPanel } from "./optouts_panel";

const DAYS = 30;
const n = (v) => Number(v || 0).toLocaleString("en-US");
const share = (part, of) => (of ? `${((part / of) * 100).toFixed(part && part / of < 0.01 ? 2 : 1).replace(/\.0$/, "")}% of sent` : "");

// Real figures from the email this project sent.
function Figures({ projectId }) {
  const [rows, setRows] = useState(undefined);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    messageTotals(projectId, DAYS).then((r) => alive && setRows(r));
    return () => {
      alive = false;
    };
  }, [projectId, tick]);
  if (rows === undefined) return <LoadingArea panel label="Loading figures" />;
  if (rows === null) return <LoadError what="your sending figures" onRetry={() => setTick((t) => t + 1)} />;
  const mail = rows.filter((r) => r.channel === "email");
  const sum = (key) => mail.reduce((total, r) => total + (r[key] || 0), 0);
  const sent = sum("sent");
  const complaints = sum("complained");
  const bounces = sum("bounced");
  const warning = sent >= 100 && complaints / sent > 0.003
    ? "More than 3 in 1,000 people marked your email as spam. Mail providers start blocking senders around here. Write only to people who asked for it."
    : sent >= 100 && bounces / sent > 0.05 ? "More than 5% of your email bounced. Remove old addresses before your next send." : "";
  return (
    <SectionCard title={`Your email in the last ${DAYS} days`} description="Campaigns, sequences, workflows and announcements. Tickets and receipts aren't counted here.">
      <StatsBar stats={[
        { label: "Sent", value: n(sent) },
        { label: "Failed", value: n(sum("failed")) },
        { label: "Opened", value: n(sum("opened")), footer: share(sum("opened"), sent) },
        { label: "Clicked", value: n(sum("clicked")), footer: share(sum("clicked"), sent) },
        { label: "Delivered", value: n(sum("delivered")), footer: share(sum("delivered"), sent) },
        { label: "Bounced", value: n(bounces), footer: share(bounces, sent) },
        { label: "Spam reports", value: n(complaints), footer: share(complaints, sent) },
        { label: "Unsubscribed", value: n(sum("unsubscribed")), footer: share(sum("unsubscribed"), sent) },
      ]} />
      <p className="mt-3 text-sm text-text-secondary">{warning || "Delivered, bounced and spam reports come from the mail service and can take a few minutes. Opens are an estimate."}</p>
    </SectionCard>
  );
}

export function DeliverabilityScreen() {
  const { projectId } = useProject();
  return (
    <CampaignSettingsScreen title="Deliverability" description="Who your messages come from, and whether they arrive." feature="deliverability">
      {({ slice, set }) => (
        <>
          <Figures key={projectId} projectId={projectId} />
          <SectionCard title="Sender" description="Mail goes out from Geiger's own verified address with your name on it. Sending from your own domain isn't available yet.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From name" hint="Leave empty to use your organizer name.">
                <Input value={slice.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="e.g. Acme Events" className="bg-surface-card" />
              </Field>
              <Field label="Replies go to">
                <Input type="email" value={slice.replyTo} onChange={(e) => set({ replyTo: e.target.value })} placeholder="hello@yourcompany.com" className="bg-surface-card" />
              </Field>
            </div>
          </SectionCard>
          <SectionCard title="Footer" description="Added to every marketing email, along with the unsubscribe link.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Postal address" hint="Required by anti-spam laws. Marketing email can't be sent without it.">
                <Textarea rows={2} value={slice.footerAddress} onChange={(e) => set({ footerAddress: e.target.value })} placeholder="123 Main St, City, Country" className="bg-surface-card" />
              </Field>
              <Field label="Unsubscribe link text">
                <Input value={slice.unsubscribeText} onChange={(e) => set({ unsubscribeText: e.target.value })} placeholder="Unsubscribe from these emails" className="bg-surface-card" />
              </Field>
            </div>
          </SectionCard>
          <SectionCard title="Limits and tracking">
            <SettingsList>
              <SettingRow title="Count opens and clicks" description="Adds a tiny image and sends links through Geiger first. Turn it off if your guests' privacy rules require it." checked={slice.track !== false} onCheckedChange={(track) => set({ track })} />
            </SettingsList>
            <Field label="Most emails per day" hint="0 means no limit. The rest wait for the next day (UTC)." className="mt-4 max-w-xs">
              <Input type="number" min={0} value={slice.dailyCap} onChange={(e) => set({ dailyCap: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className="bg-surface-card tabular-nums" />
            </Field>
          </SectionCard>
          <OptoutsPanel key={`optouts-${projectId}`} projectId={projectId} />
        </>
      )}
    </CampaignSettingsScreen>
  );
}

export default DeliverabilityScreen;
