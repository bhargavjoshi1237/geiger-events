"use client";

import React, { useEffect, useState } from "react";
import { Copy, Loader2, RefreshCw, Unplug } from "lucide-react";
import { LogoLoading } from "@geiger/ui";
import { toast } from "sonner";

import { Field, LoadError, ScreenHeader, SectionCard, StatusPill } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { callJson } from "@/lib/messaging/post_json";
import { getCampaignSettings, updateCampaignSettings } from "@/lib/supabase/campaigns";
import { getConnections } from "@/lib/supabase/message_sends";
import { formatDateTime } from "./constants";

const API = "/api/connections/twilio";
const STATUS = { connected: { label: "Connected", variant: "success", dotClass: "bg-emerald-400" }, error: { label: "Not working", variant: "destructive", dotClass: "bg-red-400" } };

function CopyLine({ value }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-card px-3 py-2">
      <code className="min-w-0 flex-1 truncate text-xs text-foreground">{value}</code>
      <Button size="icon-sm" variant="ghost" aria-label="Copy address" onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copied."), () => toast.error("Couldn't copy to the clipboard."))}><Copy className="h-4 w-4" /></Button>
    </div>
  );
}

export function TextingSettingsScreen() {
  const { projectId } = useProject();
  const [state, setState] = useState({ loading: true });
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState({ sid: "", token: "" });
  const [senders, setSenders] = useState({ smsFrom: "", whatsappFrom: "", countryCode: "" });
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let alive = true;
    Promise.all([getConnections(projectId), getCampaignSettings(projectId)]).then(([connections, settings]) => {
      if (!alive) return;
      const twilio = connections?.twilio || null;
      setState({ loading: false, failed: !connections || !settings, twilio, texting: settings?.config?.texting || {} });
      setSenders({ smsFrom: twilio?.info.smsFrom || "", whatsappFrom: twilio?.info.whatsappFrom || "", countryCode: settings?.config?.texting?.countryCode || "" });
    });
    return () => {
      alive = false;
    };
  }, [projectId, tick]);

  const run = async (key, options, done) => {
    setBusy(key);
    const res = await callJson(API, { ...options, body: { projectId, ...options.body } });
    setBusy("");
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    if (res.connection) setState((s) => ({ ...s, twilio: res.connection }));
    if (done) toast.success(done);
    return true;
  };

  const connect = async () => {
    if (await run("connect", { body: form }, "Twilio is connected.")) setForm({ sid: "", token: "" });
  };
  const saveSenders = async () => {
    setBusy("senders");
    const merged = await updateCampaignSettings(projectId, { texting: { ...state.texting, countryCode: senders.countryCode.trim() } });
    setBusy("");
    if (!merged) return toast.error("Couldn't save the country code.");
    return run("senders", { method: "PATCH", body: { smsFrom: senders.smsFrom, whatsappFrom: senders.whatsappFrom } }, "Saved.");
  };
  const disconnect = async () => {
    if (!(await confirm({ title: "Disconnect Twilio?", description: "Your credentials are deleted here. Texts and WhatsApp messages still waiting will fail.", action: "Disconnect", destructive: true }))) return;
    if (await run("disconnect", { method: "DELETE" }, "Twilio is disconnected.")) setTick((t) => t + 1);
  };

  const { twilio } = state;
  const spin = (key) => (busy === key ? <Loader2 className="h-4 w-4 animate-spin" /> : null);
  const inbound = typeof window === "undefined" ? "" : `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/m/twilio/inbound?p=${projectId}`;

  return (
    <MainScreenWrapper>
      <ScreenHeader title="SMS & WhatsApp" description="Texts go out through your own Twilio account. Twilio charges you for each message; Geiger adds nothing on top." />
      {state.failed ? <LoadError what="your Twilio connection" onRetry={() => { setState({ loading: true }); setTick((t) => t + 1); }} /> : state.loading ? (
        <div className="flex justify-center rounded-xl border border-border bg-surface-subtle py-16"><LogoLoading size={40} label="Loading your connection" /></div>
      ) : (
        <div className="space-y-6">
          <SectionCard title="Twilio account" description="Find both values on the first page of the Twilio Console. The token is stored encrypted and never shown again." action={twilio ? <StatusPill status={twilio.status} map={STATUS} /> : null}>
            {twilio ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-foreground">{twilio.info.accountName || "Twilio"} · ends in {twilio.info.accountEnd}</p>
                  <p className="text-text-secondary">{twilio.status === "error" ? twilio.lastError : `Checked ${formatDateTime(twilio.checkedAt)}`}</p>
                  {twilio.info.trial ? <p className="text-text-secondary">This is a trial account, so Twilio only texts numbers you verified with them.</p> : null}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => run("check", { method: "PUT" })}>{spin("check") || <RefreshCw className="h-4 w-4" />} Check Again</Button>
                  <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={disconnect}>{spin("disconnect") || <Unplug className="h-4 w-4" />} Disconnect</Button>
                </div>
              </div>
            ) : null}
            {!twilio || twilio.status === "error" ? (
              <div className={twilio ? "mt-4 border-t border-border pt-4" : ""}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Account SID"><Input value={form.sid} autoComplete="off" onChange={(e) => setForm({ ...form, sid: e.target.value })} placeholder="AC…" className="bg-surface-card" /></Field>
                  <Field label="Auth Token"><Input type="password" value={form.token} autoComplete="new-password" onChange={(e) => setForm({ ...form, token: e.target.value })} className="bg-surface-card" /></Field>
                </div>
                <Button className="mt-4" disabled={Boolean(busy) || !form.sid.trim() || !form.token.trim()} onClick={connect}>{spin("connect")} Connect Twilio</Button>
              </div>
            ) : null}
          </SectionCard>
          {twilio ? (
            <>
              <SectionCard title="Senders" description="Use a number from your Twilio account, or a messaging service SID that starts with MG.">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Texts come from"><Input value={senders.smsFrom} onChange={(e) => setSenders({ ...senders, smsFrom: e.target.value })} placeholder="+1 555 010 0100" className="bg-surface-card" /></Field>
                  <Field label="WhatsApp messages come from" hint="A number WhatsApp approved for you in Twilio."><Input value={senders.whatsappFrom} onChange={(e) => setSenders({ ...senders, whatsappFrom: e.target.value })} placeholder="+1 555 010 0100" className="bg-surface-card" /></Field>
                  <Field label="Your country code" hint="Added to numbers saved without one, like 07700 900123. Leave empty to skip those people."><Input value={senders.countryCode} onChange={(e) => setSenders({ ...senders, countryCode: e.target.value })} placeholder="+44" className="max-w-[8rem] bg-surface-card" /></Field>
                </div>
                <Button className="mt-4" disabled={Boolean(busy)} onClick={saveSenders}>{spin("senders")} Save Senders</Button>
              </SectionCard>
              <SectionCard title="Replies" description="In Twilio, open your number or messaging service and paste this under &quot;A message comes in&quot;. Then people who reply STOP are taken off your list here too.">
                <CopyLine value={inbound} />
              </SectionCard>
            </>
          ) : null}
        </div>
      )}
      {dialog}
    </MainScreenWrapper>
  );
}

export default TextingSettingsScreen;
