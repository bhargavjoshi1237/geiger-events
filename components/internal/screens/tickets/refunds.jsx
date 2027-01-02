"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Inbox, RotateCcw, SlidersHorizontal, Trash2 } from "lucide-react";

import {
  Field,
  SectionCard,
  SettingsList,
  SettingRow,
  StatusPill,
  EmptyState,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { Textarea } from "@geiger/ui/textarea";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useProject } from "@/context/project-context";
import {
  listRefundRequests,
  updateRefundRequest,
  softDeleteRefundRequest,
} from "@/lib/supabase/refunds";
import { issueRefund } from "@/lib/supabase/order_refunds";
import { getOrder } from "@/lib/supabase/orders";
import { putBack, settle } from "@/lib/settle";
import { refundDone } from "@/components/internal/screens/orders/constants";
import { RefundDialog } from "@/components/internal/screens/orders/order_detail_drawer";
import { useProjectCurrency } from "@/components/internal/screens/orders/use_project_currency";

import { SettingsScreen } from "./settings_kit";
import { NumField as Num } from "./controls";
import { LogoLoading } from "@geiger/ui";
import {
  currency,
  formatDate,
  defaultRefundConfig,
  REFUND_STATUS_MAP,
} from "./constants";

const NEXT_STATUS = ["Requested", "Approved", "Denied", "Refunded"];

// The refund request inbox — one row per buyer request, with status changes.
// Rendered as a section body, so its hooks are its own.
function RefundRequestsList() {
  const { projectId } = useProject();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  // The request being refunded, with the order the money comes from.
  const [refunding, setRefunding] = useState(null);
  const [pending, setPending] = useState(false);
  const base = useProjectCurrency();

  useEffect(() => {
    let alive = true;
    listRefundRequests(projectId).then((res) => {
      if (!alive) return;
      setRows(res ?? []);
      setLoadFailed(Boolean(projectId) && !res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const setStatus = (row, status) => {
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, status } : r)),
    );
    settle(updateRefundRequest(row.id, { status }), {
      success: `Marked ${status.toLowerCase()}.`,
      error: `Couldn't mark the request ${status.toLowerCase()}. Try again.`,
      undo: () => setRows((prev) => prev.map((r) => (r.id === row.id ? row : r))),
    });
  };

  const openRefund = async (row) => {
    const order = await getOrder(row.orderId);
    if (!order) toast.error("Couldn't load the order. Try again.");
    else if (order.cancelledAt) toast.error("This order is cancelled, so it can't be refunded here.");
    else if (order.refundedTotal >= order.total) toast.error("Nothing is left to refund on this order.");
    else setRefunding({ row, order });
  };

  const refund = async (input) => {
    setPending(true);
    const res = await issueRefund({ orderId: refunding.order.id, ...input });
    setPending(false);
    if (!res.ok) {
      toast.error(res.error || "Couldn't refund this order.");
      return;
    }
    const { row } = refunding;
    setRefunding(null);
    toast.success(refundDone(input.amount, res, refunding.order.currency));
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status: "Refunded" } : r)));
    if (!(await updateRefundRequest(row.id, { status: "Refunded" }))) {
      setRows((prev) => prev.map((r) => (r.id === row.id ? row : r)));
      toast.error("The refund went through, but the request still shows as open. Remove it from this list.");
    }
  };

  const remove = (row) => {
    const index = rows.findIndex((r) => r.id === row.id);
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    settle(softDeleteRefundRequest(row.id), {
      success: "Request removed.",
      error: "Couldn't remove the request. Try again.",
      undo: () => setRows((prev) => putBack(prev, row, index)),
    });
  };

  if (loadFailed) return <LoadError what="your refund requests" onRetry={retryLoad} />;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <LogoLoading size={40} label="Loading requests" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <EmptyState
        icon={RotateCcw}
        title="No refund requests"
        description="When buyers ask for a refund, it shows up here to review."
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
                  {r.buyerName || r.buyerEmail || "Unknown buyer"}
                </span>
                <StatusPill status={r.status} map={REFUND_STATUS_MAP} />
              </div>
              <p className="mt-0.5 truncate text-xs text-text-secondary">
                {currency(r.amount, r.currency || base)} · {r.reason || "No reason given"} ·{" "}
                {formatDate(r.createdAt)}
              </p>
            </div>
            <ActionMenu
              label="Refund actions"
              items={[
                ...NEXT_STATUS.filter((s) => s !== r.status).map((s) =>
                  s === "Refunded" && r.orderId
                    ? { key: s, label: "Refund order", onSelect: () => openRefund(r) }
                    : { key: s, label: `Mark ${s.toLowerCase()}`, onSelect: () => setStatus(r, s) },
                ),
                { separator: true },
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
      {refunding ? (
        <RefundDialog
          open
          onOpenChange={(open) => !open && setRefunding(null)}
          order={refunding.order}
          askedAmount={refunding.row.amount}
          onConfirm={refund}
          pending={pending}
        />
      ) : null}
    </SectionCard>
  );
}

// --- Edit sections -----------------------------------------------------------
// settings_kit renders each as an element, never calls it.

function RefundPolicySection({ config, set }) {
  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          icon={RotateCcw}
          title="Allow refunds"
          description="Lets buyers ask for a refund in their account until the window closes."
          checked={!!config.enabled}
          onCheckedChange={(v) => set({ enabled: v })}
        />
        <SettingRow
          title="Auto-approve requests"
          description="Sends the money straight back to the card when a request is within your terms."
          checked={!!config.autoApprove}
          onCheckedChange={(v) => set({ autoApprove: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

function RefundTermsSection({ config, set }) {
  return (
    <div className="space-y-6">
      <SectionCard bare>
        <div className="grid gap-4">
          <Num
            fullWidth
            label="Refund window"
            hint="Days before the event refunds close."
            value={config.windowDays ?? 7}
            onChange={(v) => set({ windowDays: v })}
            unit="days"
          />
          <Field label="Processing fees">
            <Select
              value={config.feeHandling || "absorb"}
              onValueChange={(v) => set({ feeHandling: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="absorb">Refund in full</SelectItem>
                <SelectItem value="deduct">Keep processing fees</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </SectionCard>

      <SectionCard bare>
        <Field label="Policy text" hint="Shown to buyers on the event page.">
          <Textarea
            rows={3}
            value={config.policyText || ""}
            onChange={(e) => set({ policyText: e.target.value })}
            placeholder="e.g. Full refunds up to 7 days before the event."
          />
        </Field>
      </SectionCard>
    </div>
  );
}

const SECTIONS = [
  {
    key: "policy",
    label: "Refund policy",
    icon: RotateCcw,
    desc: "Whether and when buyers can get their money back. An event's order policy or a ticket type's own refund rule wins over this.",
    render: RefundPolicySection,
  },
  {
    key: "terms",
    label: "Terms",
    icon: SlidersHorizontal,
    desc: "The window, fee handling, and policy text shown to buyers.",
    render: RefundTermsSection,
  },
  {
    key: "requests",
    label: "Requests",
    icon: Inbox,
    desc: "Refund requests from buyers. Approve, deny, or refund them.",
    render: RefundRequestsList,
  },
];

export function RefundsScreen() {
  return (
    <SettingsScreen
      module="refund"
      title="Refunds"
      description="Set your project's refund policy and review buyer refund requests."
      defaultConfig={defaultRefundConfig}
      sections={SECTIONS}
    />
  );
}

export default RefundsScreen;
