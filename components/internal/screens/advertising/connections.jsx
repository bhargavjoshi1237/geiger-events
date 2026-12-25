"use client";

import React, { useEffect, useState } from "react";
import { Link2, Loader2, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, LoadingArea } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { toast } from "sonner";

import { formatDateTime } from "@/components/internal/screens/campaigns/constants";
import { Field, LoadError, ScreenHeader, SectionCard, StatusPill, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { callJson } from "@/lib/messaging/post_json";
import { adAccounts } from "@/lib/supabase/advertising";
import { AD_PLATFORMS } from "./constants";

const PATH = "/api/connections/ads";
const STATUS = {
  connected: { label: "Connected", variant: "success", dotClass: "bg-emerald-400" },
  error: { label: "Needs attention", variant: "danger", dotClass: "bg-red-400" },
  none: { label: "Not connected", variant: "neutral", dotClass: "bg-[#737373]" },
};
const FORM = {
  meta_ads: {
    help: <>In Meta Business Settings, add a system user, give it your ad account, and make a token with ads_read. Add ads_management to pause and resume from here. <a className="underline underline-offset-4" href="https://developers.facebook.com/docs/marketing-api/system-users/overview" target="_blank" rel="noreferrer">How system users work</a></>,
    fields: [{ key: "accountId", label: "Ad account ID", placeholder: "act_1234567890" }, { key: "token", label: "Access token", secret: true }],
  },
  google_ads: {
    help: <>You need a Google Cloud project with the Google Ads API switched on and at least Explorer access, plus an OAuth client and refresh token made for it. This is easiest with someone technical. <a className="underline underline-offset-4" href="https://developers.google.com/google-ads/api/rest/auth" target="_blank" rel="noreferrer">Google&apos;s guide</a></>,
    fields: [{ key: "customerId", label: "Customer ID", placeholder: "123-456-7890" }, { key: "managerId", label: "Manager account ID", hint: "Only if you reach the account through one." }, { key: "clientId", label: "OAuth client ID" }, { key: "clientSecret", label: "OAuth client secret", secret: true }, { key: "refreshToken", label: "Refresh token", secret: true }],
  },
};

function ConnectDialog({ platform, projectId, onClose, onDone }) {
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = FORM[platform.value];
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await callJson(PATH, { body: { ...draft, projectId, platform: platform.value } });
    setBusy(false);
    if (res.error) return setError(res.error);
    if (res.synced) toast.success(`${platform.label} is connected.`);
    else toast.warning(`${platform.label} is connected, but its figures couldn't be read yet. ${res.message}`);
    return onDone();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto bg-background sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Connect {platform.label}</DialogTitle>
          <DialogDescription>{form.help}</DialogDescription>
        </DialogHeader>
        <form id="connect-ads" onSubmit={submit} className="grid gap-4" autoComplete="off">
          {form.fields.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              <Input type={f.secret ? "password" : "text"} autoComplete={f.secret ? "new-password" : "off"} placeholder={f.placeholder} value={draft[f.key] || ""} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} />
            </Field>
          ))}
          {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
          <p className="text-xs text-text-tertiary">Stored encrypted on the server. Nobody can read it back here.</p>
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="connect-ads" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Check and Connect</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConnectionsScreen() {
  const { projectId } = useProject();
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [connecting, setConnecting] = useState(null);
  const [busy, setBusy] = useState("");
  const [tick, setTick] = useState(0);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let alive = true;
    adAccounts(projectId).then((rows) => {
      if (!alive) return;
      setAccounts(rows || []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, tick, setLoadFailed]);

  const run = async (platform, method, done) => {
    setBusy(platform.value);
    const res = await callJson(PATH, { method, body: { projectId, platform: platform.value } });
    setBusy("");
    setTick((t) => t + 1);
    if (res.error) toast.error(res.error);
    else toast.success(done);
  };
  const disconnect = async (platform) => {
    if (await confirm({ title: `Disconnect ${platform.label}?`, description: "The stored credentials are deleted. Figures already read stay, but stop updating. Your ads keep running.", action: "Disconnect", destructive: true })) await run(platform, "DELETE", `${platform.label} is disconnected.`);
  };

  return (
    <MainScreenWrapper>
      <ScreenHeader title="Connections" description="Your own ad accounts. Their campaigns, spend and clicks are read every hour." />
      <p className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">Ads are made in Meta Ads Manager or Google Ads. Making them from here would need a developer app that Meta and Google have approved, and Geiger doesn&apos;t have one. You can read results here, and pause or resume campaigns.</p>
      {loadFailed ? <LoadError what="your ad accounts" onRetry={retryLoad} /> : loading ? <LoadingArea panel label="Loading connections" /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {AD_PLATFORMS.map((platform) => {
            const account = accounts.find((a) => a.kind === platform.value);
            const working = busy === platform.value;
            return (
              <SectionCard key={platform.value} title={platform.label} description={platform.blurb} action={<StatusPill status={account?.status || "none"} map={STATUS} />}>
                <div className="space-y-4 text-sm">
                  {account ? (
                    <dl className="grid grid-cols-[8rem_1fr] gap-y-2">
                      <dt className="text-text-secondary">Account</dt><dd className="truncate text-foreground">{account.info.accountName || "Unnamed"} (ends {account.info.accountEnd})</dd>
                      <dt className="text-text-secondary">Currency</dt><dd className="text-foreground">{account.info.currency || "Unknown"}</dd>
                      <dt className="text-text-secondary">Last read</dt><dd className="text-foreground">{account.info.syncedAt ? formatDateTime(account.info.syncedAt) : "Not yet"}</dd>
                    </dl>
                  ) : <p className="text-text-secondary">Connect it to see its campaigns next to your real ticket sales.</p>}
                  {account?.last_error ? <p className="text-red-700 dark:text-red-300">{account.last_error}</p> : null}
                  <div className="flex flex-wrap gap-2">
                    <Button variant={account ? "outline" : "default"} disabled={working} onClick={() => setConnecting(platform)}><Link2 className="h-4 w-4" /> {account ? "Replace Credentials" : "Connect"}</Button>
                    {account ? (
                      <>
                        <Button variant="outline" disabled={working} onClick={() => run(platform, "PUT", "Figures are up to date.")}>{working ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Read Now</Button>
                        <Button variant="ghost" disabled={working} onClick={() => disconnect(platform)}>Disconnect</Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}
      {connecting ? <ConnectDialog platform={connecting} projectId={projectId} onClose={() => setConnecting(null)} onDone={() => { setConnecting(null); setTick((t) => t + 1); }} /> : null}
      {dialog}
    </MainScreenWrapper>
  );
}

export default ConnectionsScreen;
