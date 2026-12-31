"use client";

import { useState } from "react";
import { CreditCard, ExternalLink, Info, Loader2, RefreshCw, Unplug } from "lucide-react";
import { AccountStatusBadge } from "@geiger/pay/react";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";

import { SectionCard } from "@/components/internal/shared/screen_kit";
import { isConnected } from "./status";

// An organization's account at one payment provider: how it stands, and connecting or disconnecting it.
//   actions    from useAccountActions
//   meta       the line under the account's name; `intro` replaces it until one is connected
//   continues  the owner still has something to finish at the provider, by connecting again
//   picker     shown beside the connect button, e.g. Stripe's country
//   children   more rows, only while connected
export function AccountCard({ label, description, icon: Icon = CreditCard, account, canManage, actions, meta, intro, continues = false, picker = null, badge = null, rows = [], notice = null, disconnectNote, children }) {
  const [confirming, setConfirming] = useState(false);
  const connected = isConnected(account);
  const connect = (text) => (
    <Button size="sm" className="bg-primary text-primary-foreground" onClick={actions.connect} disabled={actions.isPending}>
      {actions.busy("connect") ? <Loader2 className="animate-spin" /> : null}
      {text}
    </Button>
  );

  let note = notice;
  if (!canManage && !connected) note = `Only organization owners can connect ${label}.`;
  else if (!canManage && continues) note = `Only organization owners can finish ${label} setup.`;

  return (
    <SectionCard title={label} description={description} bodyPadding={false}>
      <div className="divide-y divide-border">
        <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card">
              <Icon className="size-4 text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-medium text-foreground">
                  {connected ? account.displayName || `${label} account` : "No account connected"}
                </p>
                <AccountStatusBadge status={account?.status} />
                {connected && account.livemode === false ? <Badge variant="outline">Test mode</Badge> : null}
                {connected ? badge : null}
              </div>
              <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-text-secondary">{connected ? meta : intro}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            {!connected && canManage ? (
              <>
                {picker}
                {connect(`Connect ${label}`)}
              </>
            ) : null}
            {connected && canManage && continues ? connect("Continue Setup") : null}
            {connected && account.dashboardUrl ? (
              <Button size="sm" variant="outline" asChild>
                <a href={account.dashboardUrl} target="_blank" rel="noreferrer">
                  Open {label}
                  <ExternalLink />
                </a>
              </Button>
            ) : null}
            {connected ? (
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-text-secondary"
                onClick={actions.refresh}
                disabled={actions.isPending}
                aria-label="Refresh status"
                title="Refresh status"
              >
                {actions.busy("refresh") ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              </Button>
            ) : null}
            {connected && canManage ? (
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-text-secondary hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300"
                onClick={() => setConfirming(true)}
                disabled={actions.isPending}
                aria-label={`Disconnect ${label}`}
                title={`Disconnect ${label}`}
              >
                <Unplug />
              </Button>
            ) : null}
          </div>
        </div>

        {connected
          ? rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                <span className="text-text-secondary">{row.label}</span>
                <span className="text-right text-foreground">{row.value}</span>
              </div>
            ))
          : null}

        {note ? (
          <p className="flex items-center gap-2 px-4 py-3 text-xs text-text-secondary">
            <Info className="size-3.5 shrink-0 text-text-tertiary" />
            {note}
          </p>
        ) : null}

        {connected ? children : null}
      </div>

      <Dialog open={confirming} onOpenChange={(open) => !actions.isPending && setConfirming(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disconnect {label}?</DialogTitle>
            <DialogDescription>
              Your Geiger apps will stop taking payments through {label} for this organization. Past payments and your {label} account
              stay as they are. {disconnectNote}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={actions.isPending}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => actions.disconnect(() => setConfirming(false))}
              disabled={actions.isPending}
            >
              {actions.busy("disconnect") ? <Loader2 className="size-4 animate-spin" /> : null}
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}
