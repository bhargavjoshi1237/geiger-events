"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Chrome, Facebook, DollarSign, Store, Plug, Link2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  ScreenHeader,
  StatsBar,
  StatusPill,
  Field,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, cn, LoadingArea } from "@geiger/ui";
import { Input } from "@geiger/ui/input";
import { useProject } from "@/context/project-context";
import { getUser } from "@/lib/supabase/user";
import { advertisingApi } from "@/lib/supabase/advertising";
import { putBack, settle } from "@/lib/settle";
import { AD_PLATFORMS, CONNECTION_STATUS_MAP } from "./constants";

const PLATFORM_ICON = {
  google_adsense: DollarSign,
  facebook_marketplace: Store,
  google_ads: Chrome,
  meta_ads: Facebook,
};

export function ConnectionsScreen() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [userId, setUserId] = useState(null);
  const [connectTarget, setConnectTarget] = useState(null);
  const [accountName, setAccountName] = useState("");
  const [disconnectTarget, setDisconnectTarget] = useState(null);
  const { projectId } = useProject();

  useEffect(() => {
    let alive = true;
    advertisingApi.list(projectId, "connection").then((rows) => {
      if (!alive) return;
      setRecords(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const byPlatform = useMemo(() => {
    const map = {};
    for (const r of records) if (r.config?.platform) map[r.config.platform] = r;
    return map;
  }, [records]);

  const connectedCount = Object.keys(byPlatform).length;

  const stats = [
    { label: "Platforms", value: String(AD_PLATFORMS.length), footer: "Available to link" },
    { label: "Connected", value: String(connectedCount), footer: "Active channels" },
    {
      label: "Not connected",
      value: String(AD_PLATFORMS.length - connectedCount),
      footer: "Awaiting setup",
    },
  ];

  const openConnect = (platform) => {
    setConnectTarget(platform);
    setAccountName("");
  };

  const confirmConnect = () => {
    if (!connectTarget) return;
    const name = accountName.trim();
    if (!name) {
      flagField("Ad account name", "Enter the ad account name to connect.");
      return;
    }
    const record = {
      id: crypto.randomUUID(),
      module: "connection",
      name: connectTarget.label,
      status: "Connected",
      coverUrl: "",
      config: {
        platform: connectTarget.value,
        accountName: name,
        accountId: "",
        syncedAt: new Date().toISOString(),
      },
      createdBy: userId,
      projectId,
    };
    setRecords((prev) => [record, ...prev]);
    setConnectTarget(null);
    settle(advertisingApi.create(record), {
      success: `Connected ${connectTarget.label}.`,
      error: `Couldn't connect ${connectTarget.label}. Try again.`,
      undo: () => setRecords((prev) => prev.filter((r) => r.id !== record.id)),
      onSaved: (saved) => setRecords((prev) => prev.map((r) => (r.id === saved.id ? saved : r))),
    });
  };

  const disconnect = (platform) => {
    setDisconnectTarget(null);
    const record = byPlatform[platform.value];
    if (!record) return;
    const index = records.findIndex((r) => r.id === record.id);
    setRecords((prev) => prev.filter((r) => r.id !== record.id));
    settle(advertisingApi.remove(record.id), {
      success: `Disconnected ${platform.label}.`,
      error: `Couldn't disconnect ${platform.label}. Try again.`,
      undo: () => setRecords((prev) => putBack(prev, record, index)),
    });
  };

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Connections"
        description="Link your ad platforms once, then control campaigns, budgets, and insights from here — no jumping between dashboards."
      />

      <StatsBar stats={stats} columns={3} />

      {loadFailed ? (
        <LoadError what="your ad connections" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading connections" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {AD_PLATFORMS.map((platform) => {
            const record = byPlatform[platform.value];
            const connected = Boolean(record);
            const Icon = PLATFORM_ICON[platform.value] || Plug;
            return (
              <div
                key={platform.value}
                className="flex flex-col gap-4 rounded-xl border border-border bg-surface-subtle p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-lg bg-surface-card",
                        platform.accent,
                      )}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="font-medium text-foreground">{platform.label}</p>
                      <p className="text-xs text-text-secondary">{platform.blurb}</p>
                    </div>
                  </div>
                  <StatusPill
                    status={connected ? "Connected" : "Not connected"}
                    map={CONNECTION_STATUS_MAP}
                  />
                </div>

                {connected ? (
                  <div className="rounded-lg bg-surface-card px-3 py-2 text-sm text-muted-foreground">
                    Account:{" "}
                    <span className="text-foreground">{record.config.accountName || "—"}</span>
                  </div>
                ) : (
                  <p className="text-sm text-text-tertiary">
                    Not linked yet. Connect an ad account to start running campaigns.
                  </p>
                )}

                <div className="mt-auto">
                  {connected ? (
                    <Button
                      variant="outline"
                      className="border-border bg-transparent text-red-700 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300"
                      onClick={() => setDisconnectTarget(platform)}
                    >
                      Disconnect
                    </Button>
                  ) : (
                    <Button
                      className="bg-primary text-primary-foreground hover:bg-primary/90"
                      onClick={() => openConnect(platform)}
                    >
                      <Link2 className="h-4 w-4" /> Connect
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(connectTarget)} onOpenChange={(o) => !o && setConnectTarget(null)}>
        <DialogContent className="border-border bg-surface-subtle">
          <DialogHeader>
            <DialogTitle>Connect {connectTarget?.label}</DialogTitle>
            <DialogDescription>
              Name the ad account you&apos;re linking. A live sync would authorise via {connectTarget?.label};
              for now this stores the account so campaigns and budgets can target it.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              confirmConnect();
            }}
            className="grid gap-4 py-2"
          >
            <Field label="Ad account name">
              <Input
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="e.g. Acme Events — Main"
                autoFocus
              />
            </Field>
          </form>
          <DialogFooter>
            <Button
              variant="outline"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={() => setConnectTarget(null)}
            >
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={confirmConnect}
            >
              Connect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!disconnectTarget}
        onOpenChange={(o) => !o && setDisconnectTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Disconnect {disconnectTarget?.label}</DialogTitle>
            <DialogDescription>
              Are you sure you want to disconnect{" "}
              <span className="font-medium text-foreground">
                {disconnectTarget?.label}
              </span>
              ? Campaigns and budgets linked to it will stop syncing. This
              action can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDisconnectTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                if (disconnectTarget) disconnect(disconnectTarget);
              }}
            >
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

export default ConnectionsScreen;
