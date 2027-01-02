"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Percent, Plus, Ticket, ShoppingCart } from "lucide-react";

import {
  EditorSectionHeader,
  Field,
  LoadError,
  useLoadRetry,
  SectionEmpty,
} from "@/components/internal/shared/screen_kit";
import { SearchableList } from "@/components/internal/shared/searchable_list";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useEventConfig } from "@/lib/events/use-event-config";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { listRecords } from "@/lib/supabase/ticketing";
import { useEventCurrency } from "@/components/internal/screens/orders/use_project_currency";
import { DiscountStub } from "@/components/internal/screens/tickets/discount_stub";
import { codeReach, reachLabel, withCode } from "@/lib/events/discount_tickets";

import { LogoLoading } from "@geiger/ui";
const DEFAULT_SETTINGS = { enabled: true, appliesTo: "order" };

export function EventDiscountsSection({ event, headerItem }) {
  const { projectId } = useProject();
  const currency = useEventCurrency(event);
  const { setTab } = useWorkspaceUrl();
  const [settings, , saveSettings] = useEventConfig(event, "discountSettings", DEFAULT_SETTINGS);
  const [attached, , saveAttached] = useEventConfig(event, "attached", {});
  const [tickets, , saveTickets, savingTickets] = useEventConfig(event, "tickets", []);
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    listRecords(projectId, "discount").then((rows) => {
      if (!alive) return;
      setCoupons((rows ?? []).filter((r) => r.kind === "coupon"));
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const cfg = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const enabled = cfg.enabled !== false;
  const selected = useMemo(
    () => (Array.isArray(attached.discount) ? attached.discount : []),
    [attached.discount],
  );

  const patch = (p, opts) => saveSettings({ ...cfg, ...p }, opts);

  // A code works where a ticket lists it, so the switch writes the tickets; `attached` only puts it first in each ticket's picker.
  const hasTickets = Array.isArray(tickets) && tickets.length > 0;
  const isOn = (r) => codeReach(tickets, r.id) > 0;
  const toggleCoupon = async (r) => {
    if (savingTickets || !hasTickets) return;
    const on = !isOn(r);
    const label = r.config?.code || r.name || "The code";
    const ok = await saveTickets(withCode(tickets, r.id, on), { successMsg: on ? `${label} works on every ticket.` : `${label} is off for this event.` });
    if (!ok) return;
    const others = selected.filter((x) => x !== r.id);
    saveAttached({ ...attached, discount: on ? [...others, r.id] : others });
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Discounts"}
        description={
          headerItem?.desc ||
          "Codes buyers can type at checkout, and which of this event's tickets take them."
        }
        action={
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTab("Discounts & Codes")}
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          >
            <Plus className="h-4 w-4" /> Create Codes
          </Button>
        }
      />

      <div className="space-y-4 rounded-xl border border-border bg-surface-card p-4">
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-sm font-medium text-foreground">Allow discount codes</span>
            <span className="mt-0.5 block text-xs text-text-secondary">
              Checkout shows a code field on tickets that take a code.
            </span>
          </span>
          <Switch
            checked={enabled}
            onCheckedChange={(v) =>
              patch({ enabled: v }, { successMsg: v ? "Discount codes on." : "Discount codes off." })
            }
          />
        </label>
        {enabled ? (
          <div className="border-t border-border pt-4">
            <Field label="Discount applies to" hint="What a code takes its percentage or amount off.">
              <Select value={cfg.appliesTo} onValueChange={(v) => patch({ appliesTo: v })}>
                <SelectTrigger className="max-w-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="order">
                    <span className="flex items-center gap-2">
                      <ShoppingCart className="h-4 w-4" /> Whole order (tickets and add-ons)
                    </span>
                  </SelectItem>
                  <SelectItem value="tickets">
                    <span className="flex items-center gap-2">
                      <Ticket className="h-4 w-4" /> Tickets only
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        ) : null}
      </div>

      {enabled ? (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium text-foreground">
              Codes for this event
            </p>
            <p className="mt-0.5 text-xs text-text-secondary">
              {hasTickets
                ? "Switching a code on puts it on every ticket. To use it on some tickets only, choose it in those tickets under Tickets."
                : "Add a ticket under Tickets first. A code only works on a ticket."}
            </p>
            {event?.ticketRules?.earlybird && event?.earlybird?.stackable === false ? (
              <p className="mt-0.5 text-xs text-text-secondary">
                Codes don&apos;t work while the early-bird price is on. You can change that under Early-bird.
              </p>
            ) : null}
          </div>

          {loadFailed ? (
            <LoadError what="your discounts" onRetry={retryLoad} />
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-10 text-sm text-text-secondary">
              <LogoLoading size={40} label="Loading codes" />
            </div>
          ) : coupons.length ? (
            <SearchableList
              items={coupons}
              itemLabel="codes"
              textOf={(r) => `${r.name || ""} ${r.config?.code || ""}`}
              isOn={isOn}
              className="space-y-3"
            >
              {(r) => (
                <DiscountStub
                  key={r.id}
                  code={r.config?.code}
                  discountType={r.config?.discountType}
                  value={r.config?.value}
                  currency={currency}
                  usageLimit={r.config?.usageLimit}
                  rules={r.config?.rules}
                  active={r.active}
                  attached={isOn(r)}
                  scopeLabel={reachLabel(tickets, r.id)}
                  onToggle={() => toggleCoupon(r)}
                  control={
                    <Switch
                      checked={isOn(r)}
                      disabled={savingTickets || !hasTickets}
                      onCheckedChange={() => toggleCoupon(r)}
                      aria-label={`${r.config?.code || r.name || "Code"} on this event`}
                    />
                  }
                />
              )}
            </SearchableList>
          ) : (
            <SectionEmpty
              compact
              icon={Percent}
              title="No coupon codes yet"
              description="Create one under Discounts & Codes, then switch it on here."
              actionLabel="Create Code"
              onAction={() => setTab("Discounts & Codes")}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

export default EventDiscountsSection;
