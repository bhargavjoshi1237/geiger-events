"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Eye, FileText, Mail, Receipt } from "lucide-react";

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
import {
  ListPagination,
  usePagination,
} from "@/components/internal/shared/pagination";
import { ActionMenu } from "@geiger/ui/action-menu";
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { listProjectOrders } from "@/lib/supabase/orders";
import { openInvoice, sendReceipt } from "@/lib/supabase/order_events";

import { OrderDetailDrawer } from "./order_detail_drawer";
import {
  ORDER_STATUS_MAP,
  RECEIPT_STATUS_FILTER_OPTIONS,
  currency,
  formatDate,
  totals,
} from "./constants";
import { useOrderSettings } from "./use_order_settings";

export function BillingReceiptsScreen() {
  const { ref } = useOrderSettings();
  const { projectId } = useProject();
  const [orders, setOrders] = useState([]);
  const [eventNames, setEventNames] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [eventId, setEventId] = useState("all");
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([listProjectOrders(projectId), listEvents(projectId)]).then(
      ([ord, events]) => {
        if (!alive) return;
        setOrders(ord ?? []);
        const map = {};
        for (const e of events ?? []) map[e.id] = e.name;
        setEventNames(map);
        setLoadFailed(Boolean(projectId) && !ord);
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const documents = useMemo(() => orders.filter((o) => !o.cancelledAt), [orders]);

  const eventFilterOptions = useMemo(
    () => [
      { value: "all", label: "All Events" },
      ...Object.entries(eventNames).map(([id, name]) => ({ value: id, label: name })),
    ],
    [eventNames],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((o) => {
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
  }, [documents, search, status, eventId, eventNames, ref]);

  // Every active filter joins the reset key, so changing one drops back to page 1.
  const pager = usePagination(filtered, {
    resetKey: `${search}|${status}|${eventId}`,
  });

  const stats = useMemo(() => {
    return [
      { label: "Receipts", value: String(documents.length), footer: "One per order" },
      { label: "Billed", value: totals(documents, (o) => o.total), footer: "Across all receipts" },
      { label: "Buyers", value: String(new Set(documents.map((o) => o.email)).size), footer: "Unique emails" },
    ];
  }, [documents]);

  const openOrder = useMemo(
    () => (openId ? orders.find((o) => o.id === openId) || null : null),
    [openId, orders],
  );

  const send = (o, kind) => {
    const what = kind === "invoice" ? "Invoice" : "Receipt";
    toast.promise(
      sendReceipt(o, kind).then((res) => {
        if (!res.ok) throw new Error(res.error || `Couldn't send the ${what.toLowerCase()}.`);
        return res;
      }),
      { loading: `Sending ${what.toLowerCase()}…`, success: (res) => `${what} sent to ${res.to}.`, error: (e) => e.message },
    );
  };

  // The tab opens first, as browsers block one opened after a wait.
  const viewInvoice = async (o) => {
    const tab = window.open("", "_blank");
    const res = await openInvoice(o.id);
    if (res.ok && tab) {
      tab.opener = null;
      tab.location = res.invoiceUrl;
      return;
    }
    tab?.close();
    toast.error(res.ok ? "Your browser blocked the new tab. Allow pop-ups and try again." : res.error || "Couldn't open the invoice.");
  };

  const columns = [
    {
      key: "doc",
      header: "Receipt",
      render: (o) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
            <Receipt className="h-4 w-4" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground">{ref(o.id)}</span>
            <span className="text-xs text-text-secondary">
              {o.name || "Unnamed"} · {o.email || "—"}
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
      key: "status",
      header: "Status",
      render: (o) => (
        <StatusPill status={o.displayStatus} map={ORDER_STATUS_MAP} />
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (o) => (
        <span className="text-sm text-text-tertiary">{formatDate(o.createdAt)}</span>
      ),
    },
    {
      key: "total",
      header: "Amount",
      align: "right",
      className: "text-right font-semibold tabular-nums text-foreground dark:text-white",
      render: (o) => currency(o.total, o.currency),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (o) => (
        <ActionMenu
          label="Receipt actions"
          items={[
            { icon: Eye, label: "View order", onSelect: () => setOpenId(o.id) },
            { icon: Receipt, label: "Email receipt", disabled: !o.email, onSelect: () => send(o, "receipt") },
            { separator: true },
            { icon: FileText, label: "Open invoice", disabled: !(o.total > 0), onSelect: () => viewInvoice(o) },
            { icon: Mail, label: "Email invoice", disabled: !(o.total > 0) || !o.email, onSelect: () => send(o, "invoice") },
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Billing & Receipts"
        description="Receipts and invoices for every order — email a receipt, or open and send a numbered invoice. Your business details come from Invoices & Receipts."
      />

      <StatsBar stats={stats} columns={3} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={RECEIPT_STATUS_FILTER_OPTIONS}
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
          placeholder="Search buyer, order, event…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your receipts" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading receipts" />
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(o) => o.id}
            onRowClick={(o) => setOpenId(o.id)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={Receipt}
                  title={
                    documents.length
                      ? "No receipts match your filters"
                      : "No receipts yet"
                  }
                  description={
                    documents.length
                      ? "Try clearing the search or filters."
                      : "Each paid order gets a receipt here that you can resend or invoice."
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="receipts" />
        </div>
      )}

      <OrderDetailDrawer
        order={openOrder}
        eventName={openOrder ? eventNames[openOrder.eventId] : ""}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </MainScreenWrapper>
  );
}

export default BillingReceiptsScreen;
