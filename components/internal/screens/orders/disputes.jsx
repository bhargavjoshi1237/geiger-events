"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Hourglass, MessageSquareWarning, Plus, Scale, Trash2, XCircle } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  ListPagination,
  usePagination,
} from "@/components/internal/shared/pagination";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { listProjectOrders } from "@/lib/supabase/orders";
import {
  listDisputes,
  createDispute,
  updateDispute,
  softDeleteDispute,
} from "@/lib/supabase/order_disputes";

import {
  DISPUTE_STATUS_MAP,
  DISPUTE_STATUS_FILTER_OPTIONS,
  currency,
  formatDate,
  totals,
} from "./constants";
import { useOrderSettings } from "./use_order_settings";
import { putBack, settle } from "@/lib/settle";

const DISPUTE_STATUSES = ["Needs response", "Under review", "Won", "Lost"];

// One icon per outcome so the row menu can be scanned, not read.
const DISPUTE_STATUS_ICONS = {
  "Needs response": MessageSquareWarning,
  "Under review": Hourglass,
  Won: CheckCircle2,
  Lost: XCircle,
};

function NewDisputeDialog({ open, onOpenChange, orders, onCreate }) {
  const { ref } = useOrderSettings();
  const [orderId, setOrderId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [evidenceDue, setEvidenceDue] = useState("");

  const pickOrder = (id) => {
    setOrderId(id);
    const o = orders.find((x) => x.id === id);
    if (o) setAmount(String(o.total));
  };

  const submit = () => {
    if (!orderId) {
      flagField("Order", "Pick the order being disputed.");
      return;
    }
    const o = orders.find((x) => x.id === orderId);
    onCreate({
      orderId,
      eventId: o?.eventId ?? null,
      amount: Number(amount) || 0,
      reason: reason.trim(),
      evidenceDueAt: evidenceDue || null,
    });
    setOrderId("");
    setAmount("");
    setReason("");
    setEvidenceDue("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-background">
        <DialogHeader>
          <DialogTitle>Log a dispute</DialogTitle>
          <DialogDescription>
            For payments taken outside Stripe. Disputes on card payments through your Stripe account are added here by themselves.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <Field label="Order">
            <Select value={orderId} onValueChange={pickOrder}>
              <SelectTrigger>
                <SelectValue placeholder="Select the disputed order" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {orders.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {ref(o.id)} · {o.name || "Unnamed"} · {currency(o.total, o.currency)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="tabular-nums"
              />
            </Field>
            <Field label="Evidence due">
              <Input
                type="date"
                value={evidenceDue}
                onChange={(e) => setEvidenceDue(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Reason" hint="Optional: the reason the bank gave.">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Product not received"
            />
          </Field>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={submit}
          >
            Log Dispute
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DisputesScreen() {
  const { ref } = useOrderSettings();
  const { projectId } = useProject();
  const [disputes, setDisputes] = useState([]);
  const [orders, setOrders] = useState([]);
  const [eventNames, setEventNames] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [eventId, setEventId] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listDisputes(projectId),
      listProjectOrders(projectId),
      listEvents(projectId),
    ]).then(([dp, ord, events]) => {
      if (!alive) return;
      setDisputes(dp ?? []);
      setOrders(ord ?? []);
      const map = {};
      for (const e of events ?? []) map[e.id] = e.name;
      setEventNames(map);
      setLoadFailed(Boolean(projectId) && !dp);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const ordersById = useMemo(() => {
    const m = {};
    for (const o of orders) m[o.id] = o;
    return m;
  }, [orders]);

  const eventFilterOptions = useMemo(
    () => [
      { value: "all", label: "All Events" },
      ...Object.entries(eventNames).map(([id, name]) => ({ value: id, label: name })),
    ],
    [eventNames],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return disputes.filter((d) => {
      if (status !== "all" && d.status !== status) return false;
      const o = ordersById[d.orderId];
      if (eventId !== "all" && (d.eventId || o?.eventId) !== eventId) return false;
      if (
        q &&
        !`${o?.name || ""} ${eventNames[d.eventId] || ""} ${ref(d.orderId)} ${d.reason}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [disputes, search, status, eventId, ordersById, eventNames, ref]);

  // Every active filter joins the reset key, so changing one drops back to page 1.
  const pager = usePagination(filtered, {
    resetKey: `${search}|${status}|${eventId}`,
  });

  const stats = useMemo(() => {
    const open = disputes.filter((d) => !["Won", "Lost"].includes(d.status));
    const needs = disputes.filter((d) => d.status === "Needs response").length;
    const atStake = open.map((d) => ({ amount: d.amount, currency: d.currency || ordersById[d.orderId]?.currency }));
    const won = disputes.filter((d) => d.status === "Won").length;
    return [
      { label: "Open", value: String(open.length), footer: `${needs} need response` },
      { label: "At stake", value: totals(atStake, (d) => d.amount), footer: "Open disputes" },
      { label: "Won", value: String(won), footer: "Resolved in your favour" },
      { label: "Total", value: String(disputes.length), footer: "All-time" },
    ];
  }, [disputes, ordersById]);

  const handleCreate = (draft) => {
    const id = crypto.randomUUID();
    const optimistic = {
      id,
      ...draft,
      projectId,
      status: "Needs response",
      createdAt: new Date().toISOString(),
    };
    setDisputes((prev) => [optimistic, ...prev]);
    settle(createDispute({ ...draft, id, projectId }), {
      success: "Dispute logged.",
      error: "Couldn't save the dispute. Try again.",
      undo: () => setDisputes((prev) => prev.filter((d) => d.id !== id)),
      onSaved: (saved) => setDisputes((prev) => prev.map((d) => (d.id === id ? saved : d))),
    });
  };

  const setStatusFor = (d, next) => {
    const put = (status) => setDisputes((prev) => prev.map((x) => (x.id === d.id ? { ...x, status } : x)));
    put(next);
    settle(updateDispute(d.id, { status: next }), {
      success: `Marked ${next.toLowerCase()}.`,
      error: "Couldn't change this dispute. Try again.",
      undo: () => put(d.status),
    });
  };

  const remove = (d) => {
    const index = disputes.indexOf(d);
    setDisputes((prev) => prev.filter((x) => x.id !== d.id));
    settle(softDeleteDispute(d.id), {
      success: "Dispute removed.",
      error: "Couldn't remove this dispute. Try again.",
      undo: () => setDisputes((prev) => putBack(prev, d, index)),
    });
  };

  const columns = [
    {
      key: "dispute",
      header: "Dispute",
      render: (d) => {
        const o = ordersById[d.orderId];
        return (
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
              <Scale className="h-4 w-4" />
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-medium text-foreground">
                {o?.name || "Unknown buyer"}
              </span>
              <span className="text-xs text-text-secondary">
                {ref(d.orderId)} · {eventNames[d.eventId] || "—"}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: "reason",
      header: "Reason",
      render: (d) => (
        <span className="flex flex-col gap-1 text-sm text-text-secondary">
          {d.reason || "—"}
          <span className="text-xs text-text-tertiary">{d.provider ? `From ${d.provider}` : d.stripeId ? "From Stripe" : "Logged by hand"}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (d) => <StatusPill status={d.status} map={DISPUTE_STATUS_MAP} />,
    },
    {
      key: "due",
      header: "Evidence due",
      render: (d) => (
        <span className="text-sm text-text-tertiary">{formatDate(d.evidenceDueAt)}</span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      className: "text-right font-semibold tabular-nums text-foreground dark:text-white",
      render: (d) => currency(d.amount, d.currency || ordersById[d.orderId]?.currency),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (d) => (
        <ActionMenu
          label="Dispute actions"
          items={[
            // Stripe decides these, so the answer is given there and the status follows by itself.
            ...(d.stripeId
              ? [{ icon: ExternalLink, label: "Respond in Stripe", href: `https://dashboard.stripe.com/${d.demo ? "test/" : ""}disputes/${encodeURIComponent(d.stripeId)}` }]
              : [
                  ...DISPUTE_STATUSES.filter((s) => s !== d.status).map((s) => ({
                    key: s,
                    icon: DISPUTE_STATUS_ICONS[s],
                    label: `Mark ${s.toLowerCase()}`,
                    onSelect: () => setStatusFor(d, s),
                  })),
                  { separator: true },
                  { icon: Trash2, label: "Remove", variant: "destructive", onSelect: () => setRemoveTarget(d) },
                ]),
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Disputes & Chargebacks"
        description="Card payments buyers have disputed with their bank. Disputes in your connected Stripe account arrive here by themselves; answer them in Stripe before the evidence is due."
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> Log Dispute
          </Button>
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={DISPUTE_STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={eventId}
            onValueChange={setEventId}
            options={eventFilterOptions}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search buyer, order, reason…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your disputes" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading disputes" />
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(d) => d.id}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={Scale}
                  title={disputes.length ? "No disputes match your filters" : "No disputes"}
                  description={
                    disputes.length
                      ? "Try clearing the search or filters."
                      : "When a buyer disputes a card payment, it appears here with its deadline. You can also log one by hand for a payment taken elsewhere."
                  }
                  action={
                    disputes.length ? null : (
                      <Button
                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={() => setCreateOpen(true)}
                      >
                        <Plus className="h-4 w-4" /> Log Dispute
                      </Button>
                    )
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="disputes" />
        </div>
      )}

      <NewDisputeDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        orders={orders}
        onCreate={handleCreate}
      />

      <Dialog
        open={!!removeTarget}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove dispute</DialogTitle>
            <DialogDescription>
              Remove the dispute against{" "}
              <span className="font-medium text-foreground">
                {ordersById[removeTarget?.orderId]?.name || "this order"} ·{" "}
                {ref(removeTarget?.orderId)}
              </span>
              ? This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                remove(removeTarget);
                setRemoveTarget(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

export default DisputesScreen;
