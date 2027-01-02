"use client";

import React, { useEffect, useMemo, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { listProjectOrders } from "@/lib/supabase/orders";
import {
  listOrderRefunds,
  updateRefundStatus,
  softDeleteOrderRefund,
} from "@/lib/supabase/order_refunds";

import { OrderDetailDrawer } from "./order_detail_drawer";
import {
  REFUND_STATUS_MAP,
  REFUND_STATUS_FILTER_OPTIONS,
  currency,
  formatDate,
  reasonLabel,
  methodLabel,
  totals,
} from "./constants";
import { useOrderSettings } from "./use_order_settings";
import { putBack, settle } from "@/lib/settle";

const NEXT_STATUS = ["Requested", "Approved", "Denied", "Issued"];

export function RefundsCenterScreen() {
  const { ref } = useOrderSettings();
  const { projectId } = useProject();
  const [refunds, setRefunds] = useState([]);
  const [orders, setOrders] = useState([]);
  const [eventNames, setEventNames] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [eventId, setEventId] = useState("all");
  const [ticket, setTicket] = useState("all");
  const [openId, setOpenId] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listOrderRefunds(projectId),
      listProjectOrders(projectId),
      listEvents(projectId),
    ]).then(([rf, ord, events]) => {
      if (!alive) return;
      setRefunds(rf ?? []);
      setOrders(ord ?? []);
      const map = {};
      for (const e of events ?? []) map[e.id] = e.name;
      setEventNames(map);
      setLoadFailed(Boolean(projectId) && (!rf || !ord));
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

  const ticketFilterOptions = useMemo(
    () => [
      { value: "all", label: "All tickets" },
      ...[...new Set(orders.flatMap((o) => o.lines.map((line) => line.name)))]
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ value: name, label: name })),
    ],
    [orders],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return refunds.filter((r) => {
      if (status !== "all" && r.status !== status) return false;
      const o = ordersById[r.orderId];
      if (eventId !== "all" && (r.eventId || o?.eventId) !== eventId) return false;
      if (ticket !== "all" && !o?.lines.some((line) => line.name === ticket)) return false;
      if (
        q &&
        !`${o?.name || ""} ${o?.email || ""} ${eventNames[r.eventId] || ""} ${ref(r.orderId)}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [refunds, search, status, eventId, ticket, ordersById, eventNames, ref]);

  const stats = useMemo(() => {
    const issued = refunds.filter((r) => r.status === "Issued");
    // Each refund is in its own order's currency.
    const amounts = issued.map((r) => ({ amount: r.amount, currency: ordersById[r.orderId]?.currency }));
    const refundedOrders = orders.filter((o) => o.refundedTotal > 0).length;
    const pending = refunds.filter((r) => r.status === "Requested").length;
    const paid = orders.filter((o) => o.total > 0).length;
    const rate = paid ? Math.round((refundedOrders / paid) * 100) : 0;
    return [
      { label: "Refunds", value: String(refunds.length), footer: `${pending} pending` },
      { label: "Issued", value: String(issued.length), footer: "Completed" },
      { label: "Refunded", value: totals(amounts, (r) => r.amount), footer: "Total refunded" },
      { label: "Refund rate", value: `${rate}%`, footer: "Of paid orders" },
    ];
  }, [refunds, orders, ordersById]);

  const openOrder = useMemo(
    () => (openId ? orders.find((o) => o.id === openId) || null : null),
    [openId, orders],
  );

  const setStatusFor = (r, next) => {
    const put = (status) => setRefunds((prev) => prev.map((x) => (x.id === r.id ? { ...x, status } : x)));
    put(next);
    settle(updateRefundStatus(r.id, next), {
      success: `Marked ${next.toLowerCase()}.`,
      error: "Couldn't change this refund. Try again.",
      undo: () => put(r.status),
    });
  };

  const remove = (r) => {
    const index = refunds.indexOf(r);
    setRefunds((prev) => prev.filter((x) => x.id !== r.id));
    settle(softDeleteOrderRefund(r.id), {
      success: "Refund removed.",
      error: "Couldn't remove this refund. Try again.",
      undo: () => setRefunds((prev) => putBack(prev, r, index)),
    });
  };

  const columns = [
    {
      key: "buyer",
      header: "Buyer",
      render: (r) => {
        const o = ordersById[r.orderId];
        return (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground">
              {o?.name || "Unknown buyer"}
            </span>
            <span className="text-xs text-text-secondary">
              {ref(r.orderId)} · {eventNames[r.eventId] || "—"}
            </span>
          </div>
        );
      },
    },
    {
      key: "reason",
      header: "Reason",
      render: (r) => (
        <span className="text-sm text-text-secondary">
          {reasonLabel(r.reasonCode)} · {methodLabel(r.method)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusPill status={r.status} map={REFUND_STATUS_MAP} />,
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      className: "text-right font-semibold tabular-nums text-foreground dark:text-white",
      render: (r) => currency(r.amount, ordersById[r.orderId]?.currency),
    },
    {
      key: "date",
      header: "Date",
      align: "right",
      className: "text-right text-text-tertiary",
      render: (r) => <span className="text-xs">{formatDate(r.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (r) => (
        <ActionMenu
          label="Refund actions"
          items={[
            { icon: RotateCcw, label: "View Order", onSelect: () => setOpenId(r.orderId) },
            // A refund Stripe has sent is final, so only recorded ones can be changed.
            ...(r.stripeRefundId
              ? []
              : [
                  { separator: true },
                  ...NEXT_STATUS.filter((s) => s !== r.status).map((s) => ({
                    key: s,
                    label: `Mark ${s.toLowerCase()}`,
                    onSelect: () => setStatusFor(r, s),
                  })),
                  { separator: true },
                  {
                    icon: Trash2,
                    label: "Remove",
                    variant: "destructive",
                    onSelect: () => setRemoveTarget(r),
                  },
                ]),
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Refunds & Cancellations"
        description="Every refund raised against an order. Open an order to refund it in full or in part."
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={REFUND_STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={eventId}
            onValueChange={setEventId}
            options={eventFilterOptions}
            height="h-9"
          />
          <FilterDropdown
            value={ticket}
            onValueChange={setTicket}
            options={ticketFilterOptions}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search buyer, order, event…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your refunds" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading refunds" />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(r) => r.id}
          onRowClick={(r) => setOpenId(r.orderId)}
          empty={
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={RotateCcw}
                title={refunds.length ? "No refunds match your filters" : "No refunds yet"}
                description={
                  refunds.length
                    ? "Try clearing the search or filters."
                    : "Refund any order and it'll be tracked here."
                }
              />
            </div>
          }
        />
      )}

      <OrderDetailDrawer
        order={openOrder}
        eventName={openOrder ? eventNames[openOrder.eventId] : ""}
        onOpenChange={(o) => !o && setOpenId(null)}
        onRefunded={() => {
          listOrderRefunds(projectId).then((rf) => setRefunds(rf ?? []));
        }}
      />

      <Dialog
        open={!!removeTarget}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove refund</DialogTitle>
            <DialogDescription>
              Remove the {currency(removeTarget?.amount || 0, ordersById[removeTarget?.orderId]?.currency)} refund against{" "}
              <span className="font-medium text-foreground">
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

export default RefundsCenterScreen;
