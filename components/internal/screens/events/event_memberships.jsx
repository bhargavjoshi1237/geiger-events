"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Plus } from "lucide-react";

import { EditorSectionHeader, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import { cn } from "@/lib/utils";
import { useEventConfig } from "@/lib/events/use-event-config";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { listRecordsByModules } from "@/lib/supabase/ticketing";
import { currency } from "../tickets/constants";
import { useProjectCurrency } from "../orders/use_project_currency";

import { LogoLoading } from "@geiger/ui";
function priceLabel(config, code) {
  const price = Number(config.price) || 0;
  if (price === 0) return "Free";
  const period =
    config.billingPeriod && config.billingPeriod !== "one-time"
      ? `/${config.billingPeriod}`
      : "";
  return `${currency(price, code)}${period}`;
}

export function EventMembershipsSection({ event, headerItem }) {
  const { projectId } = useProject();
  const { setTab } = useWorkspaceUrl();
  const code = useProjectCurrency();
  const [attached, , save] = useEventConfig(event, "attached", {});
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    listRecordsByModules(projectId, ["membership"]).then((rows) => {
      if (!alive) return;
      setPlans((rows ?? []).filter((r) => r.active));
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const { perEvent, global } = useMemo(() => {
    const per = [];
    const all = [];
    for (const p of plans) {
      if (p.config?.applyToAllEvents) all.push(p);
      else per.push(p);
    }
    return { perEvent: per, global: all };
  }, [plans]);

  const selected = Array.isArray(attached.membership)
    ? attached.membership
    : [];

  const toggle = (id) => {
    const next = selected.includes(id)
      ? selected.filter((x) => x !== id)
      : [...selected, id];
    save({ ...attached, membership: next });
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Memberships"}
        description={
          headerItem?.desc ||
          "Enable membership plans for this event. Members get the plan's discount here. Manage the plans themselves under Membership Plans."
        }
      />

      {loadFailed ? (
        <LoadError what="your membership plans" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-12 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading plans" />
        </div>
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border bg-surface-card px-6 py-10">
          <p className="text-sm text-text-secondary">No membership plans yet.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTab("Membership Plans")}
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          >
            <Plus className="h-4 w-4" /> Create one
          </Button>
        </div>
      ) : (
        <>
          {global.length ? (
            <div className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-xs text-text-secondary">
              <span className="font-medium text-muted-foreground">
                Applies to all events automatically:{" "}
              </span>
              {global.map((p) => p.name).join(", ")}
            </div>
          ) : null}

          {perEvent.length ? (
            <div className="space-y-3">
              {perEvent.map((p) => {
                const on = selected.includes(p.id);
                const disc = Number(p.config?.discountPercent) || 0;
                return (
                  <div
                    key={p.id}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border border-border bg-surface-card p-4 transition-opacity",
                      on ? "" : "opacity-60",
                    )}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-subtle text-muted-foreground">
                      {p.config?.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.config.posterUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <BadgeCheck className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">
                        {p.name}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        <span className="tabular-nums">
                          {priceLabel(p.config || {}, code)}
                        </span>
                        {" · "}
                        {disc ? `${disc}% member discount` : "no discount"}
                      </p>
                    </div>
                    <div className="flex items-center self-center">
                      <Switch
                        checked={on}
                        onCheckedChange={() => toggle(p.id)}
                        aria-label={
                          on ? `Disable ${p.name}` : `Enable ${p.name}`
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-text-tertiary">
              All membership plans apply to every event. Create a per-event plan
              under Membership Plans to enable it here.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default EventMembershipsSection;
