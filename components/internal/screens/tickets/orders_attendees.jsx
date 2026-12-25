"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Repeat, RotateCcw, ScrollText, Settings2, ShoppingBag, UserCheck, Zap } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ListPagination, usePagination } from "@/components/internal/shared/pagination";
import {
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  SegmentedTabs,
  SettingsList,
  SettingRow,
  SectionCard,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { LoadingArea } from "@geiger/ui";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { listProjectOrders } from "@/lib/supabase/orders";
import { RecordsScreen } from "./records_kit";
import { Segmented, NumField as Num } from "./controls";
import { currency, formatDate } from "./constants";

// --- Order policies (attachable) ---------------------------------------------

const KINDS = [
  {
    value: "policy",
    label: "Order policy",
    defaultConfig: {
      selfService: true,
      refundPolicy: "partial",
      refundApproval: "manual",
      refundWindowDays: 7,
      allowNameChange: true,
      allowTicketTransfer: false,
    },
  },
];

function summarizePolicy(r) {
  const c = r.config || {};
  const refund =
    c.refundPolicy === "none"
      ? "No refunds"
      : `${c.refundPolicy === "full" ? "Full" : "Partial"} refunds`;
  return `${refund} · transfers ${c.allowTicketTransfer ? "on" : "off"}`;
}

// --- Policy edit sections ----------------------------------------------------
// records_kit renders each as an element, never calls it.

function SelfServiceSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          title="Let buyers manage their order"
          description="Lets buyers ask for refunds, transfer tickets and change the name in their account, within the rules below."
          checked={config.selfService ?? true}
          onCheckedChange={(v) => set({ selfService: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

function PolicyRefundsSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <div className="space-y-6">
      <SectionCard bare>
        <div className="grid gap-4">
          <Field label="Policy">
            <Select
              value={config.refundPolicy || "partial"}
              onValueChange={(v) => set({ refundPolicy: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No refunds</SelectItem>
                <SelectItem value="partial">Partial</SelectItem>
                <SelectItem value="full">Full</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {config.refundPolicy !== "none" ? (
            <Num
              label="Request window"
              hint="Days before the event."
              value={config.refundWindowDays ?? 7}
              onChange={(v) => set({ refundWindowDays: v })}
            />
          ) : null}
        </div>
      </SectionCard>

      {config.refundPolicy !== "none" ? (
        <SectionCard bare>
          <Field
            label="Approval"
            hint="Automatic sends full refunds straight back to the card. Partial refunds always wait for you."
          >
            <Segmented
              value={config.refundApproval || "manual"}
              onChange={(v) => set({ refundApproval: v })}
              options={[
                { value: "auto", label: "Automatic", icon: Zap },
                { value: "manual", label: "Manual review", icon: UserCheck },
              ]}
            />
          </Field>
        </SectionCard>
      ) : null}
    </div>
  );
}

function PolicyTransfersSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          title="Allow name changes"
          checked={config.allowNameChange ?? true}
          onCheckedChange={(v) => set({ allowNameChange: v })}
        />
        <SettingRow
          title="Allow ticket transfer"
          checked={config.allowTicketTransfer ?? false}
          onCheckedChange={(v) => set({ allowTicketTransfer: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

const POLICY_SECTIONS = [
  {
    key: "selfService",
    label: "Self-service",
    icon: Settings2,
    desc: "What buyers can change about their order themselves.",
    render: SelfServiceSection,
  },
  {
    key: "refunds",
    label: "Refunds",
    icon: RotateCcw,
    desc: "Your refund policy and how requests are handled.",
    render: PolicyRefundsSection,
  },
  {
    key: "transfers",
    label: "Transfers",
    icon: Repeat,
    desc: "Whether attendees can hand a ticket to someone else.",
    render: PolicyTransfersSection,
  },
];

// --- View switch -------------------------------------------------------------

// Transient view switch, not a saved field, so it goes straight to the suite's
// tab component rather than through the Segmented form control.
function ViewTabs({ view, setView }) {
  return (
    <SegmentedTabs
      className="w-fit sm:w-fit"
      value={view}
      onChange={setView}
      tabs={[
        { value: "policies", label: "Policies", icon: ScrollText },
        { value: "orders", label: "Orders", icon: ShoppingBag },
      ]}
    />
  );
}

// --- Cross-event orders list -------------------------------------------------

function OrdersListView({ tabs }) {
  const { projectId } = useProject();
  const [orders, setOrders] = useState([]);
  const [eventNames, setEventNames] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([listProjectOrders(projectId), listEvents(projectId)]).then(
      ([rows, events]) => {
        if (!alive) return;
        setOrders(rows ?? []);
        const map = {};
        for (const e of events ?? []) map[e.id] = e.name;
        setEventNames(map);
        setLoadFailed(Boolean(projectId) && !rows);
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) =>
      q
        ? `${o.name} ${o.email} ${eventNames[o.eventId] || ""}`
            .toLowerCase()
            .includes(q)
        : true,
    );
  }, [orders, search, eventNames]);

  // Filtering runs client-side over the full project list, so paging happens
  // here too. Changing the search drops the user back to page 1.
  const pager = usePagination(filtered, { resetKey: search });

  const countLabel = search.trim()
    ? `${pager.total.toLocaleString("en-US")} of ${orders.length.toLocaleString("en-US")} orders`
    : `${orders.length.toLocaleString("en-US")} ${orders.length === 1 ? "order" : "orders"}`;

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Orders & Attendees"
        description="Every ticket order across your events."
      />
      <Toolbar>
        <div className="flex items-center gap-2.5">
          {tabs}
          {loading ? null : (
            <span className="text-xs font-medium text-text-secondary tabular-nums">
              {countLabel}
            </span>
          )}
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search name, email, event…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your orders" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading orders" />
      ) : (
        <div className="space-y-5">
          {pager.pageItems.length ? (
            <div className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
              <div className="divide-y divide-border">
                {pager.pageItems.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center gap-3 px-4 py-3 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {o.name || "Unnamed"}
                      </p>
                      <p className="truncate text-xs text-text-secondary">
                        {eventNames[o.eventId] || "—"} · {o.lines.length > 1 ? o.ticket : `${o.ticket} ×${o.quantity}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {currency(o.total, o.currency)}
                      </p>
                      <p className="text-xs text-text-tertiary">
                        {formatDate(o.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={ShoppingBag}
                title={
                  orders.length ? "No orders match your search" : "No orders yet"
                }
                description={
                  orders.length
                    ? "Try a different search."
                    : "Ticket orders from your events will appear here."
                }
              />
            </div>
          )}
          <ListPagination {...pager} itemLabel="orders" />
        </div>
      )}
    </MainScreenWrapper>
  );
}

// --- Screen (tabbed: Policies + Orders) --------------------------------------

export function OrdersAttendeesScreen() {
  const [view, setView] = useState("policies");
  const tabs = <ViewTabs view={view} setView={setView} />;

  if (view === "orders") {
    return <OrdersListView tabs={tabs} />;
  }

  return (
    <RecordsScreen
      module="order_policy"
      title="Orders & Attendees"
      description="Reusable order policies — refunds, transfers, and self-service — that you attach to events or switch on for every event."
      singular="policy"
      icon={ShoppingBag}
      kinds={KINDS}
      summarize={summarizePolicy}
      sections={POLICY_SECTIONS}
      headerExtra={tabs}
      allEvents={{ single: true, hint: "Counts at every event that hasn't attached its own policy." }}
    />
  );
}

export default OrdersAttendeesScreen;
