"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Download, Percent, RotateCcw, Undo2 } from "lucide-react";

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
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { LoadingArea } from "@/components/internal/workspace/workspace_states";
import { useProject } from "@/context/project-context";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import { moneyTotals } from "@/lib/orders/money";
import { listCommissions, reviewCommissions } from "../lib/commissions";
import {
  COMMISSION_STATE_FILTER_OPTIONS,
  COMMISSION_STATE_MAP,
  formatDate,
  formatRate,
  money,
  REVERSAL_REASONS,
} from "../lib/constants";

// Every commission, per order. Someone approves them here; refunds take them back by themselves.
export function CommissionsScreen() {
  const { projectId } = useProject();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();

  const load = React.useCallback(
    () =>
      projectId
        ? listCommissions(projectId).then((result) => {
            setRows(result ?? []);
            setSelected(new Set());
            setLoadFailed(!result);
            setLoading(false);
          })
        : Promise.resolve(),
    [projectId, setLoadFailed],
  );

  useEffect(() => {
    load();
  }, [load, attempt]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (stateFilter !== "all" && row.state !== stateFilter) return false;
      if (!q) return true;
      return (
        (row.affiliate?.name || "").toLowerCase().includes(q) ||
        (row.order?.buyerEmail || "").toLowerCase().includes(q) ||
        (row.order?.ticketName || "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, stateFilter]);

  const stats = useMemo(() => {
    const sum = (state) => moneyTotals(rows.filter((r) => r.state === state), (r) => r.amount);
    return [
      { label: "To approve", value: sum("pending") },
      { label: "Approved, not paid", value: sum("approved") },
      { label: "Paid", value: sum("paid") },
      { label: "To take back after refunds", value: moneyTotals(rows, (r) => r.owedBack) },
    ];
  }, [rows]);

  const selectedRows = useMemo(
    () => filtered.filter((r) => selected.has(r.id)),
    [filtered, selected],
  );
  const approvable = selectedRows.filter((r) => r.state === "pending");
  const reversible = selectedRows.filter((r) => ["pending", "approved"].includes(r.state));
  const restorable = selectedRows.filter((r) => r.state === "reversed" && !["refunded", "cancelled"].includes(r.reversalReason));

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) =>
      prev.size === filtered.length ? new Set() : new Set(filtered.map((r) => r.id)),
    );

  const DONE = { approve: "approved", reverse: "turned down", restore: "put back" };
  const review = async (list, action) => {
    if (action === "reverse" && !(await confirm({ title: `Turn down ${list.length} ${list.length === 1 ? "commission" : "commissions"}?`, description: "The affiliate won't be paid for them. You can put them back later.", action: "Turn Down", destructive: true }))) return;
    setBusy(true);
    const res = await reviewCommissions(projectId, list.map((r) => r.id), action);
    setBusy(false);
    if (res.error) toast.error(res.error);
    else toast.success(`${res.changed} ${DONE[action]}.`);
    load();
  };
  const exportCsv = () => downloadCsv([
    { header: "Date", value: (r) => String(r.createdAt || "").slice(0, 10) }, { header: "Affiliate", value: (r) => r.affiliate?.name || "" }, { header: "Email", value: (r) => r.affiliate?.email || "" },
    { header: "Event", value: (r) => r.eventName }, { header: "Order", value: (r) => r.orderId }, { header: "Buyer", value: (r) => r.order?.buyerEmail || "" }, { header: "Currency", value: (r) => r.currency.toUpperCase() },
    { header: "Ticket money", value: (r) => r.baseAmount }, { header: "Commission", value: (r) => r.amount }, { header: "Take back", value: (r) => r.owedBack }, { header: "State", value: (r) => COMMISSION_STATE_MAP[r.state]?.label || r.state },
  ], filtered, "affiliate-commissions.csv");

  const columns = [
    {
      key: "select",
      header: (
        <Checkbox
          checked={filtered.length > 0 && selected.size === filtered.length}
          onCheckedChange={toggleAll}
          aria-label="Select all commissions"
        />
      ),
      render: (row) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={selected.has(row.id)}
            onCheckedChange={() => toggle(row.id)}
            aria-label={`Select commission for ${row.affiliate?.name || "affiliate"}`}
          />
        </div>
      ),
    },
    {
      key: "affiliate",
      header: "Affiliate",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">
            {row.affiliate?.name || "Unknown"}
          </p>
          <p className="truncate text-xs text-text-secondary">
            via {row.source === "code" ? "discount code" : "link"}
          </p>
        </div>
      ),
    },
    {
      key: "order",
      header: "Order",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-foreground">
            {row.order?.lines.length > 1 ? row.order.ticketName : `${row.order?.ticketName || "Ticket"} × ${row.order?.quantity || 0}`}
          </p>
          <p className="truncate text-xs text-text-secondary">
            {[row.eventName, row.order?.buyerEmail].filter(Boolean).join(" · ")}
          </p>
        </div>
      ),
    },
    {
      key: "base",
      header: "Base",
      align: "right",
      render: (row) => (
        <span className="tabular-nums text-text-secondary">
          {money(row.baseAmount, row.currency)}
        </span>
      ),
    },
    {
      key: "rate",
      header: "Rate",
      align: "right",
      render: (row) => (
        <span className="text-text-secondary">
          {formatRate(row.rateModel, row.rateValue, row.currency)}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Commission",
      align: "right",
      render: (row) => (
        <div>
          <span className="tabular-nums font-medium text-foreground">{money(row.amount, row.currency)}</span>
          {row.state !== "reversed" && row.grossAmount > row.amount ? <p className="text-xs text-text-secondary">was {money(row.grossAmount, row.currency)}</p> : null}
        </div>
      ),
    },
    {
      key: "state",
      header: "State",
      render: (row) => (
        <div className="space-y-0.5">
          <StatusPill status={row.state} map={COMMISSION_STATE_MAP} />
          {row.state === "reversed" ? <p className="text-xs text-text-secondary">{REVERSAL_REASONS[row.reversalReason] || "Turned down by hand"}</p> : null}
          {row.owedBack > 0 ? <p className="text-xs text-text-secondary">{money(row.owedBack, row.currency)} refunded after it was paid</p> : null}
        </div>
      ),
    },
    {
      key: "created",
      header: "Earned",
      render: (row) => (
        <span className="text-text-secondary">{formatDate(row.createdAt)}</span>
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Commissions"
        description="One line per order an affiliate brought. Approve them when you're happy the order will stand, then pay them out. A refund takes back the same share of the commission by itself."
        actions={<Button variant="outline" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground" disabled={!filtered.length} onClick={exportCsv}><Download className="mr-2 h-4 w-4" /> Export</Button>}
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={stateFilter}
            onValueChange={setStateFilter}
            options={COMMISSION_STATE_FILTER_OPTIONS}
          />
          {selectedRows.length > 0 ? (
            <>
              <Button size="sm" disabled={busy || !approvable.length} onClick={() => review(approvable, "approve")}><Check className="mr-2 h-4 w-4" /> Approve {approvable.length || ""}</Button>
              <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-500/10 dark:text-red-400" disabled={busy || !reversible.length} onClick={() => review(reversible, "reverse")}><Undo2 className="mr-2 h-4 w-4" /> Turn Down {reversible.length || ""}</Button>
              {restorable.length ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => review(restorable, "restore")}><RotateCcw className="mr-2 h-4 w-4" /> Put Back {restorable.length}</Button> : null}
            </>
          ) : null}
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by affiliate, buyer or ticket"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your commissions" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(row) => row.id}
          empty={
            rows.length === 0 ? (
              <EmptyState
                icon={Percent}
                title="No commissions yet"
                description="Commissions appear here once an affiliate's link or code converts a ticket sale."
              />
            ) : (
              <EmptyState
                icon={Percent}
                title="No matching commissions"
                description="No commission matches the current search and filter."
                action={
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSearch("");
                      setStateFilter("all");
                    }}
                  >
                    Clear Filters
                  </Button>
                }
              />
            )
          }
        />
      )}
      {dialog}
    </MainScreenWrapper>
  );
}

export default CommissionsScreen;
