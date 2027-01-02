"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Armchair, Ban, Download, Eye, List, Loader2, Pencil, RotateCcw, ShoppingBag } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  ScreenHeader,
  SearchInput,
  SegmentedTabs,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import {
  ListPagination,
  usePagination,
} from "@/components/internal/shared/pagination";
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
import { listOrderAnswers } from "@/lib/supabase/guest_answers";
import { listOrders, listProjectOrders, cancelOrder } from "@/lib/supabase/orders";
import { settle } from "@/lib/settle";

import { downloadCsv } from "../registrations/csv";
import { OrderDetailDrawer } from "./order_detail_drawer";
import { OrderEditOverlay } from "./order_edit_overlay";
import { OrderEditScreen } from "./order_edit_screen";
import { orderColumns } from "./orders_csv";
import { SeatSalesMap } from "./seat_sales_map";
import {
  ORDER_STATUS_MAP,
  ORDER_STATUS_FILTER_OPTIONS,
  currency,
  formatDate,
  totals,
} from "./constants";
import { useOrderSettings } from "./use_order_settings";

const VIEWS = [
  { value: "list", label: "List", icon: List },
  { value: "map", label: "Seat map", icon: Armchair },
];

// Every order in the project, or with `event` just that event's, for its own editor. `onOrders` is told whenever they change.
export function AllOrdersScreen({ event = null, onOrders }) {
  const { ref } = useOrderSettings();
  const { projectId } = useProject();
  const onlyId = event?.id;
  const onlyName = event?.name;
  const [mapEvents, setMapEvents] = useState([]);
  const [view, setView] = useState("list");
  const [orders, setOrders] = useState([]);
  const [eventNames, setEventNames] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [eventId, setEventId] = useState("all");
  const [openId, setOpenId] = useState(null);
  const [editId, setEditId] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all(onlyId ? [listOrders(onlyId), [{ id: onlyId, name: onlyName }]] : [listProjectOrders(projectId), listEvents(projectId)]).then(
      ([rows, events]) => {
        if (!alive) return;
        setOrders(rows ?? []);
        const map = {};
        for (const e of events ?? []) map[e.id] = e.name;
        setEventNames(map);
        setMapEvents(events ?? []);
        setLoadFailed(Boolean(projectId) && !rows);
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [projectId, onlyId, onlyName, attempt, setLoadFailed]);

  useEffect(() => {
    if (!loading && !loadFailed) onOrders?.(orders);
  }, [orders, loading, loadFailed, onOrders]);

  // The seat map needs one event, and that event needs a map.
  const mapEvent = event ?? mapEvents.find((e) => e.id === eventId);
  const hasMap = Boolean(mapEvent?.seating?.seatMapId);

  const eventFilterOptions = useMemo(
    () => [
      { value: "all", label: "All Events" },
      ...Object.entries(eventNames).map(([id, name]) => ({ value: id, label: name })),
    ],
    [eventNames],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (status !== "all" && o.displayStatus !== status) return false;
      if (eventId !== "all" && o.eventId !== eventId) return false;
      if (
        q &&
        !`${o.name} ${o.email} ${eventNames[o.eventId] || ""} ${ref(o.id)}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [orders, search, status, eventId, eventNames, ref]);

  const stats = useMemo(() => {
    const live = orders.filter((o) => !o.cancelledAt);
    // Cancelling an order doesn't return money, so cancelled ones still count here; refunds are what lower the net.
    const count = live.length;
    const refunded = orders.filter((o) => o.refundedTotal > 0).length;
    return [
      { label: "Gross revenue", value: totals(orders, (o) => o.total), footer: "Before refunds" },
      { label: "Net revenue", value: totals(orders, (o) => o.total - o.refundedTotal), footer: "After refunds" },
      { label: "Orders", value: String(count), footer: `${orders.length} all-time` },
      { label: "Refunded", value: totals(orders, (o) => o.refundedTotal), footer: `${refunded} ${refunded === 1 ? "order" : "orders"}` },
    ];
  }, [orders]);

  const openOrder = useMemo(
    () => (openId ? orders.find((o) => o.id === openId) || null : null),
    [openId, orders],
  );

  const editOrder = useMemo(
    () => (editId ? orders.find((o) => o.id === editId) || null : null),
    [editId, orders],
  );

  // Every active filter joins the reset key, so changing one drops back to page 1.
  const pager = usePagination(filtered, {
    resetKey: `${search}|${status}|${eventId}`,
  });

  const applyCancel = (id) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === id
          ? { ...o, cancelledAt: new Date().toISOString(), displayStatus: "Cancelled" }
          : o,
      ),
    );
  };

  const applyRefund = (id, { refundedTotal }) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === id
          ? {
              ...o,
              refundedTotal,
              displayStatus:
                refundedTotal >= o.total && o.total > 0
                  ? "Refunded"
                  : refundedTotal > 0
                    ? "Partially refunded"
                    : o.displayStatus,
            }
          : o,
      ),
    );
  };

  const applyEdit = (id, patch) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  };

  const handleRowCancel = async (o) => {
    if (o.cancelledAt) return;
    const ok = await settle(cancelOrder(o.id), {
      success: "Order cancelled.",
      error: `Couldn't cancel ${ref(o.id)}. Try again.`,
    });
    if (ok) applyCancel(o.id);
  };

  // The orders that match the filters, with what came with them and what buyers answered.
  const handleExport = async () => {
    if (!filtered.length) {
      toast.error("There are no orders to export here.");
      return;
    }
    setExporting(true);
    const answers = await listOrderAnswers({ projectId, eventId: onlyId || (eventId === "all" ? null : eventId), orders: filtered });
    setExporting(false);
    if (!answers) {
      toast.error("Couldn't load what buyers answered, so nothing was exported. Try again.");
      return;
    }
    const ticketNames = new Map((event ? [event] : mapEvents).map((e) => [e.id, new Map((e.tickets || []).map((t) => [String(t.id), t.name]))]));
    downloadCsv(orderColumns({ ref, eventNames, ticketNames, answers }), filtered, "orders.csv");
    toast.success(`Exported ${filtered.length.toLocaleString("en-US")} ${filtered.length === 1 ? "order" : "orders"}.`);
  };

  const exportButton = (
    <Button variant="outline" disabled={loading || loadFailed || exporting} onClick={handleExport}>
      {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      {exporting ? "Exporting…" : "Export"}
    </Button>
  );

  const columns = [
    {
      key: "order",
      header: "Order",
      render: (o) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground">{o.name || "Unnamed"}</span>
            <span className="text-xs text-text-secondary">
              {ref(o.id)} · {o.email || "—"}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "event",
      header: "Event",
      render: (o) => (
        <span className="text-sm text-text-secondary">
          {eventNames[o.eventId] || "—"}
        </span>
      ),
    },
    {
      key: "items",
      header: "Items",
      render: (o) => (
        <span className="text-sm text-text-secondary">
          {o.lines.length > 1 ? o.ticket : `${o.ticket} ×${o.quantity}`}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (o) => <StatusPill status={o.displayStatus} map={ORDER_STATUS_MAP} />,
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      className: "text-right font-semibold tabular-nums text-foreground dark:text-white",
      render: (o) => (
        <div>
          {currency(o.total, o.currency)}
          {o.refundedTotal > 0 ? (
            <span className="block text-xs font-normal text-red-700 dark:text-red-300">
              -{currency(o.refundedTotal, o.currency)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "date",
      header: "Date",
      align: "right",
      className: "text-right text-text-tertiary",
      render: (o) => <span className="text-xs">{formatDate(o.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (o) => (
        <ActionMenu
          label={`Actions for order ${ref(o.id)}`}
          items={[
            {
              icon: Pencil,
              label: "Edit Order",
              onSelect: () => {
                setOpenId(null);
                setEditId(o.id);
              },
            },
            { icon: Eye, label: "View Order", onSelect: () => setOpenId(o.id) },
            { icon: RotateCcw, label: "Issue Refund", onSelect: () => setOpenId(o.id) },
            { separator: true },
            {
              icon: Ban,
              label: "Cancel Order",
              variant: "destructive",
              disabled: !!o.cancelledAt,
              onSelect: () => setCancelTarget(o),
            },
          ]}
        />
      ),
    },
  ];

  // The editor takes the whole screen, the same way a record's edit page does.
  if (editOrder) {
    const Editor = event ? OrderEditOverlay : OrderEditScreen;
    return (
      <Editor
        key={editOrder.id}
        order={editOrder}
        eventName={eventNames[editOrder.eventId]}
        onBack={() => setEditId(null)}
        onView={() => {
          setEditId(null);
          setOpenId(editOrder.id);
        }}
        onSaved={applyEdit}
      />
    );
  }

  const Wrapper = event ? "div" : MainScreenWrapper;
  return (
    <Wrapper className={event ? "space-y-5" : undefined}>
      {event ? null : <ScreenHeader
        title="All Orders"
        description="Every ticket order across your events. Search, filter, and manage refunds, cancellations and receipts from one place."
        actions={exportButton}
      />}

      {event ? null : <StatsBar stats={stats} />}

      <Toolbar>
        <div className="flex items-center gap-2 sm:flex-wrap">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={ORDER_STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          {event ? null : <FilterDropdown
            value={eventId}
            onValueChange={setEventId}
            options={eventFilterOptions}
            height="h-9"
          />}
          {hasMap ? <SegmentedTabs tabs={VIEWS} value={view} onChange={setView} className="w-auto" /> : null}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={event ? "Search name, email, order…" : "Search name, email, order, event…"}
          />
          {event ? exportButton : null}
        </div>
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your orders" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading orders" />
      ) : hasMap && view === "map" ? (
        <SeatSalesMap
          key={mapEvent.id}
          event={mapEvent}
          orders={orders}
          matching={search.trim() || status !== "all" ? filtered : null}
          orderRef={ref}
          onOpen={(order) => {
            setOrders((prev) => (prev.some((o) => o.id === order.id) ? prev : [order, ...prev]));
            setOpenId(order.id);
          }}
        />
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={event ? columns.filter((c) => c.key !== "event") : columns}
            data={pager.pageItems}
            getRowKey={(o) => o.id}
            onRowClick={(o) => setOpenId(o.id)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={ShoppingBag}
                  title={orders.length ? "No orders match your filters" : "No orders yet"}
                  description={
                    orders.length
                      ? "Try clearing the search or filters."
                      : "Ticket orders from your events will show up here as they come in."
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="orders" />
        </div>
      )}

      <OrderDetailDrawer
        order={openOrder}
        eventName={openOrder ? eventNames[openOrder.eventId] : ""}
        onOpenChange={(o) => !o && setOpenId(null)}
        onRefunded={applyRefund}
        onCancelled={applyCancel}
        onReissued={(id, newId) => {
          setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, id: newId } : o)));
          setOpenId(newId);
        }}
      />

      <Dialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Order</DialogTitle>
            <DialogDescription>
              Cancel{" "}
              <span className="font-medium text-foreground">
                {ref(cancelTarget?.id)}
              </span>{" "}
              from{" "}
              <span className="font-medium text-foreground">
                {cancelTarget?.name || "this buyer"}
              </span>
              ? The buyer loses their tickets. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                handleRowCancel(cancelTarget);
                setCancelTarget(null);
              }}
            >
              <Ban className="h-4 w-4" /> Cancel Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Wrapper>
  );
}

export default AllOrdersScreen;
