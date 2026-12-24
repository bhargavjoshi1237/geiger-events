"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Inbox, Loader2, SlidersHorizontal, Trash2, Users } from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
  StatusPill,
  EmptyState,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { ActionMenu } from "@geiger/ui/action-menu";
import { Button } from "@geiger/ui/button";
import { useProject } from "@/context/project-context";
import {
  listGroupPurchases,
  softDeleteGroupPurchase,
} from "@/lib/supabase/group_purchases";
import { putBack, settle } from "@/lib/settle";
import { answerRequest } from "@/lib/supabase/order_answers";

import { useProjectCurrency } from "../orders/use_project_currency";
import { SettingsScreen } from "./settings_kit";
import { NumField as Num } from "./controls";
import { LogoLoading } from "@geiger/ui";
import {
  currency,
  formatDate,
  defaultGroupPurchaseConfig,
  GROUP_STATUS_MAP,
} from "./constants";

// Group purchases logged across the project's events. Rendered as a section
// body, so its hooks are its own.
function GroupPurchasesList() {
  const { projectId } = useProject();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [answering, setAnswering] = useState("");
  const base = useProjectCurrency();

  useEffect(() => {
    let alive = true;
    listGroupPurchases(projectId).then((res) => {
      if (!alive) return;
      setRows(res ?? []);
      setLoadFailed(Boolean(projectId) && !res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const answer = async (row, approve) => {
    setAnswering(row.id);
    const res = await answerRequest("group", row.id, approve);
    setAnswering("");
    if (!res.ok) {
      toast.error(res.error || "Couldn't save your answer. Try again.");
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status: res.answer } : r)));
    const done = approve ? "Approved." : "Declined.";
    if (res.emailed) toast.success(`${done} We've emailed ${row.organizerEmail}.`);
    else toast.warning(`${done} The email to ${row.organizerEmail} couldn't be sent, so please tell them yourself.`);
  };

  const remove = (row) => {
    const index = rows.findIndex((r) => r.id === row.id);
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    settle(softDeleteGroupPurchase(row.id), {
      success: "Group purchase removed.",
      error: "Couldn't remove the group purchase. Try again.",
      undo: () => setRows((prev) => putBack(prev, row, index)),
    });
  };

  if (loadFailed) return <LoadError what="your group purchases" onRetry={retryLoad} />;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-text-secondary">
        <LogoLoading size={40} label="Loading group purchases" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <EmptyState
        icon={Users}
        title="No group purchases yet"
        description="Group orders, and requests waiting for your approval, appear here."
      />
    );
  }

  return (
    <SectionCard bare>
      <div className="divide-y divide-border">
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium text-foreground">
                  {r.organizerName || r.organizerEmail || "Group order"}
                </span>
                <StatusPill status={r.status} map={GROUP_STATUS_MAP} />
              </div>
              <p className="mt-0.5 truncate text-xs text-text-secondary">
                {r.seats} seats · {currency(r.total, r.currency || base)}
                {r.code ? ` · ${r.code}` : ""} · {formatDate(r.createdAt)}
              </p>
            </div>
            {r.status === "Pending" ? (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="outline" disabled={Boolean(answering)} onClick={() => answer(r, false)}>
                  Decline
                </Button>
                <Button size="sm" disabled={Boolean(answering)} onClick={() => answer(r, true)}>
                  {answering === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Approve
                </Button>
              </div>
            ) : null}
            <ActionMenu
              label="Group request actions"
              items={[
                {
                  icon: Trash2,
                  label: "Remove",
                  variant: "destructive",
                  onSelect: () => remove(r),
                },
              ]}
            />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

// --- Edit sections -----------------------------------------------------------
// settings_kit renders each as an element, never calls it.

function GroupPurchasingSection({ config, set }) {
  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          icon={Users}
          title="Enable group purchasing"
          description="Offers group orders at every event that hasn't chosen for itself."
          checked={!!config.enabled}
          onCheckedChange={(v) => set({ enabled: v })}
        />
        <SettingRow
          title="Require approval"
          description="Buyers of a group order wait for your answer before they can pay. No tickets are held while they wait."
          checked={!!config.requireApproval}
          onCheckedChange={(v) => set({ requireApproval: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

function GroupDefaultsSection({ config, set }) {
  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Num
          label="Minimum seats"
          hint="Smallest order that counts as a group."
          value={config.minSeats ?? 5}
          onChange={(v) => set({ minSeats: v })}
          unit="seats"
        />
        <Num
          label="Group discount"
          value={config.defaultDiscountPercent ?? 10}
          onChange={(v) => set({ defaultDiscountPercent: v })}
          unit="%"
        />
      </div>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "settings",
    label: "Group purchasing",
    icon: Users,
    desc: "Let buyers book a block of tickets at a discount. An event can switch it on or off for itself.",
    render: GroupPurchasingSection,
  },
  {
    key: "defaults",
    label: "Defaults",
    icon: SlidersHorizontal,
    desc: "Starting values events inherit — each event can override them.",
    render: GroupDefaultsSection,
  },
  {
    key: "requests",
    label: "Group purchases",
    icon: Inbox,
    desc: "Group orders across your events, and the ones waiting for you.",
    render: GroupPurchasesList,
  },
];

export function GroupPurchasingScreen() {
  return (
    <SettingsScreen
      module="group_purchase"
      title="Group Purchasing"
      description="Enable and configure group/bulk orders, and review the group purchases placed across your events."
      defaultConfig={defaultGroupPurchaseConfig}
      sections={SECTIONS}
    />
  );
}

export default GroupPurchasingScreen;
