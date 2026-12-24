"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Eye } from "lucide-react";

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
import { listOrderRefunds } from "@/lib/supabase/order_refunds";

import { stripeFee } from "@/lib/orders/money";

import { TransactionDetailSheet } from "./transaction_detail_sheet";
import {
  TRANSACTION_TYPE_MAP,
  TRANSACTION_TYPE_FILTER_OPTIONS,
  currency,
  formatDate,
  methodLabel,
  totals,
} from "./constants";
import { useOrderSettings } from "./use_order_settings";

export function TransactionsScreen() {
  const { ref } = useOrderSettings();
  const { projectId } = useProject();
  const [orders, setOrders] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [eventNames, setEventNames] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [eventId, setEventId] = useState("all");
  const [ticket, setTicket] = useState("all");
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listProjectOrders(projectId),
      listOrderRefunds(projectId),
      listEvents(projectId),
    ]).then(([ord, rf, events]) => {
      if (!alive) return;
      setOrders(ord ?? []);
      setRefunds(rf ?? []);
      const map = {};
      for (const e of events ?? []) map[e.id] = e.name;
      setEventNames(map);
      setLoadFailed(Boolean(projectId) && (!ord || !rf));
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

  // The ledger: every charge (order) and refund merged, newest first. Each line
  // carries the record it came from so the detail sheet needs no extra fetch.
  const ledger = useMemo(() => {
    const charges = orders.map((o) => ({
      id: `c-${o.id}`,
      type: "Charge",
      orderId: o.id,
      order: o,
      refund: null,
      name: o.name || "Unnamed",
      eventId: o.eventId,
      ticket: o.ticket,
      lines: o.lines,
      method: o.stripePaymentIntentId ? "original" : "manual",
      amount: o.total,
      currency: o.currency,
      date: o.createdAt,
    }));
    const refundLines = refunds.filter((r) => r.status === "Issued").map((r) => {
      const o = ordersById[r.orderId];
      return {
        id: `r-${r.id}`,
        type: "Refund",
        orderId: r.orderId,
        order: o || null,
        refund: r,
        name: o?.name || "Unnamed",
        eventId: r.eventId || o?.eventId,
        ticket: o?.ticket,
        lines: o?.lines || [],
        method: r.method,
        amount: -r.amount,
        currency: o?.currency,
        date: r.createdAt,
      };
    });
    return [...charges, ...refundLines].sort(
      (a, b) => new Date(b.date || 0) - new Date(a.date || 0),
    );
  }, [orders, refunds, ordersById]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.filter((t) => {
      if (type !== "all" && t.type !== type) return false;
      if (eventId !== "all" && t.eventId !== eventId) return false;
      if (ticket !== "all" && !t.lines.some((line) => line.name === ticket)) return false;
      if (
        q &&
        !`${t.name} ${t.ticket || ""} ${eventNames[t.eventId] || ""} ${ref(t.orderId)}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [ledger, search, type, eventId, ticket, eventNames, ref]);

  const openTransaction = useMemo(
    () => (openId ? ledger.find((t) => t.id === openId) || null : null),
    [openId, ledger],
  );

  // Every active filter joins the reset key, so changing one drops back to page 1.
  const pager = usePagination(filtered, {
    resetKey: `${search}|${type}|${eventId}|${ticket}`,
  });

  const stats = useMemo(() => {
    const issued = refunds.filter((r) => r.status === "Issued");
    const paid = orders.filter((o) => o.total > 0);
    const known = paid.filter((o) => stripeFee(o) != null);
    return [
      { label: "Gross charged", value: totals(orders, (o) => o.total), footer: `${paid.length} charges` },
      { label: "Refunded", value: totals(orders, (o) => o.refundedTotal), footer: `${issued.length} refunds` },
      { label: "Stripe fees", value: totals(known, (o) => stripeFee(o)), footer: `Known for ${known.length} of ${paid.length} charges` },
      { label: "Net", value: totals(orders, (o) => o.total - o.refundedTotal - (stripeFee(o) || 0)), footer: "After refunds & known fees" },
    ];
  }, [orders, refunds]);

  const columns = [
    {
      key: "transaction",
      header: "Transaction",
      render: (t) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
            <ArrowLeftRight className="h-4 w-4" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground">{t.name}</span>
            <span className="text-xs text-text-secondary">
              {ref(t.orderId)} · {eventNames[t.eventId] || "—"}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (t) => <StatusPill status={t.type} map={TRANSACTION_TYPE_MAP} />,
    },
    {
      key: "method",
      header: "Method",
      render: (t) => (
        <span className="text-sm text-text-secondary">{methodLabel(t.method)}</span>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (t) => (
        <span className="text-sm text-text-tertiary">{formatDate(t.date)}</span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      className: "text-right font-semibold tabular-nums",
      render: (t) => (
        <span className={t.amount < 0 ? "text-red-700 dark:text-red-300" : "text-emerald-600 dark:text-emerald-400"}>
          {currency(t.amount, t.currency)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (t) => (
        <ActionMenu
          label={`Actions for transaction ${ref(t.orderId)}`}
          items={[
            { icon: Eye, label: "View transaction", onSelect: () => setOpenId(t.id) },
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Transactions"
        description="The money ledger — every charge and refund across your events, with the fees Stripe reported."
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={type}
            onValueChange={setType}
            options={TRANSACTION_TYPE_FILTER_OPTIONS}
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
        <LoadError what="your transactions" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading transactions" />
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(t) => t.id}
            onRowClick={(t) => setOpenId(t.id)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={ArrowLeftRight}
                  title={ledger.length ? "No transactions match your filters" : "No transactions yet"}
                  description={
                    ledger.length
                      ? "Try clearing the search or filters."
                      : "Charges and refunds will appear here as orders come in."
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="transactions" />
        </div>
      )}

      <TransactionDetailSheet
        transaction={openTransaction}
        eventName={openTransaction ? eventNames[openTransaction.eventId] : ""}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </MainScreenWrapper>
  );
}

export default TransactionsScreen;
