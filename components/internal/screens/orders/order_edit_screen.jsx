"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { CreditCard, Eye, ListPlus, Loader2, Mail, StickyNote, Ticket, User } from "lucide-react";

import { EditorShell } from "@/components/internal/shared/editor_shell";
import {
  Field,
  SectionCard,
  SegmentedTabs,
  SettingsList,
  SettingRow,
  StatusPill,
} from "@/components/internal/shared/screen_kit";
import { IconInput } from "@/components/internal/shared/icon_input";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { NumField } from "../tickets/controls";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { Textarea } from "@geiger/ui/textarea";
import { addOrderEvent } from "@/lib/supabase/order_events";
import { updateOrder } from "@/lib/supabase/orders";

import { ORDER_STATUS_MAP, currency, formatDateTime } from "./constants";
import { OrderExtras } from "./order_extras";
import { useOrderSettings } from "./use_order_settings";

// Money is stored to the cent, so everything the editor computes rounds there.
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// --- Edit sections ----------------------------------------------------------
// EditorShell renders each one as an element, never calls it.

function BuyerSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          hint="Shown on the receipt and the attendee list."
          className="sm:col-span-2"
        >
          <IconInput
            icon={User}
            wrapperClassName="w-full"
            className="w-full"
            value={config.name || ""}
            onChange={(e) => set({ name: e.target.value })}
            placeholder="Ada Lovelace"
          />
        </Field>
        <Field
          label="Email"
          hint="Where tickets, receipts and refund confirmations are sent."
          className="sm:col-span-2"
        >
          <IconInput
            icon={Mail}
            type="email"
            wrapperClassName="w-full"
            className="w-full"
            value={config.email || ""}
            onChange={(e) => set({ email: e.target.value })}
            placeholder="ada@example.com"
          />
        </Field>
      </div>
    </SectionCard>
  );
}

// An order that mixes tickets: each line belongs to its own seats and stock, so only the total can be corrected.
function MixedTickets({ lines, total, code, onTotal }) {
  return (
    <SectionCard bare>
      <SettingsList>
        {lines.map((line) => (
          <SettingRow
            key={line.ticketId}
            title={line.name}
            description={`${line.qty} × ${currency(line.unit, code)}`}
            control={
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {currency(line.unit * line.qty, code)}
              </span>
            }
          />
        ))}
      </SettingsList>
      <p className="mt-3 text-xs text-text-secondary">
        This order mixes tickets, and each one belongs to its own seats, so their names, prices and quantities can&apos;t be
        changed here.
      </p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <NumField
          label="Total"
          hint="Changing this changes the event's reported revenue."
          value={total}
          fullWidth
          unit={code.toUpperCase()}
          onChange={onTotal}
        />
      </div>
    </SectionCard>
  );
}

function TicketsSection({ record, config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });
  const price = Number(config.price) || 0;
  const quantity = Math.max(1, Number(config.quantity) || 1);
  const autoTotal = round2(price * quantity);
  // Mode is operator intent rather than a stored value: it starts out derived
  // from whether the total already equals price × quantity, then sticks once
  // picked, so an override survives a reload without a new column.
  const matchesAuto = Math.abs((Number(config.total) || 0) - autoTotal) < 0.005;
  const mode = config.totalMode || (matchesAuto ? "auto" : "manual");
  // Add-ons, discounts, a donation or tax are in the total but not in price × quantity.
  const hasMore = Math.abs(record.total - round2(record.price * record.quantity)) >= 0.005;

  const setPrice = (v) =>
    set(mode === "auto" ? { price: v, total: round2(v * quantity) } : { price: v });
  const setQuantity = (v) => {
    const q = Math.max(1, Math.round(v) || 1);
    set(mode === "auto" ? { quantity: q, total: round2(price * q) } : { quantity: q });
  };
  const setMode = (v) =>
    set(v === "auto" ? { totalMode: "auto", total: autoTotal } : { totalMode: "manual" });

  if (record.lines.length > 1) {
    return (
      <MixedTickets code={record.currency} lines={record.lines} total={Number(config.total) || 0} onTotal={(v) => set({ total: round2(v) })} />
    );
  }

  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ticket" className="sm:col-span-2">
          <IconInput
            icon={Ticket}
            wrapperClassName="w-full"
            className="w-full"
            value={config.ticket || ""}
            onChange={(e) => set({ ticket: e.target.value })}
            placeholder="General Admission"
          />
        </Field>
        <NumField
          label="Unit price"
          value={price}
          fullWidth
          unit={record.currency.toUpperCase()}
          onChange={setPrice}
        />
        <NumField
          label="Quantity"
          min={1}
          value={quantity}
          fullWidth
          unit="tickets"
          onChange={setQuantity}
        />
        <Field
          label="Total mode"
          hint={
            mode === "auto"
              ? `Auto: the total tracks unit price × quantity.${hasMore ? " That leaves out this order's add-ons, discounts and tax." : ""}`
              : "Manual: the total stays where you put it."
          }
        >
          {/* w-fit both breakpoints: the component ships `w-full sm:w-auto`,
              and `w-auto` on this flex item just stretches back to full. */}
          <SegmentedTabs
            value={mode}
            onChange={setMode}
            tabs={[
              { value: "auto", label: "Auto" },
              { value: "manual", label: "Manual" },
            ]}
            className="w-fit sm:w-fit"
          />
        </Field>
        <NumField
          label="Total"
          hint="Changing this changes the event's reported revenue."
          value={Number(config.total) || 0}
          fullWidth
          unit={record.currency.toUpperCase()}
          onChange={(v) => set({ total: round2(v) })}
        />
      </div>
    </SectionCard>
  );
}

function PaymentSection({ record, config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      {/* Stacked rather than paired: these are long mono ids that would
          truncate in a half-width cell. */}
      <div className="grid gap-4">
        <Field label="Checkout Session" hint="The payment that created this order, as Geiger knows it.">
          <IconInput
            icon={CreditCard}
            wrapperClassName="w-full"
            className="w-full font-mono text-xs"
            value={config.stripeSessionId || ""}
            onChange={(e) => set({ stripeSessionId: e.target.value })}
            placeholder="cs_…"
          />
        </Field>
        <Field label="Payment reference" hint="The payment's id at the provider that took it. Fix this if the wrong one was recorded.">
          <IconInput
            icon={CreditCard}
            wrapperClassName="w-full"
            className="w-full font-mono text-xs"
            value={config.stripePaymentIntentId || ""}
            onChange={(e) => set({ stripePaymentIntentId: e.target.value })}
            placeholder="pi_…"
          />
        </Field>
      </div>

      <div className="mt-5">
        <SettingsList>
          <SettingRow
            title="Refunded to date"
            description="Refunds are issued from the order drawer, so the ledger and timeline stay in step."
            control={
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {currency(record.refundedTotal || 0, record.currency)}
              </span>
            }
          />
          <SettingRow
            title="Cancelled"
            description="Cancelling releases the buyer's seats and booths back on sale."
            control={
              <span className="text-sm text-foreground">
                {record.cancelledAt ? formatDateTime(record.cancelledAt) : "Not cancelled"}
              </span>
            }
          />
        </SettingsList>
      </div>
    </SectionCard>
  );
}

function ExtrasSection({ record }) {
  return <OrderExtras order={record} showEmpty />;
}

function NotesSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <Field
        label="Internal note"
        hint="Private to your team, never shown to the buyer or printed on the receipt."
      >
        <Textarea
          rows={4}
          value={config.note || ""}
          onChange={(e) => set({ note: e.target.value })}
          placeholder="e.g. Buyer asked to move two tickets to a colleague."
        />
      </Field>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "buyer",
    label: "Buyer",
    icon: User,
    desc: "Who the order belongs to, and where tickets and receipts land.",
    render: BuyerSection,
  },
  {
    key: "tickets",
    label: "Tickets",
    icon: Ticket,
    desc: "What was bought and what it cost. Changing the total changes reported revenue.",
    render: TicketsSection,
  },
  {
    key: "extras",
    label: "Add-ons & answers",
    icon: ListPlus,
    desc: "What else was bought, and what the buyer answered. These can't be changed here.",
    render: ExtrasSection,
  },
  {
    key: "payment",
    label: "Payment",
    icon: CreditCard,
    desc: "The payment references on record, and what's happened to the money since checkout.",
    render: PaymentSection,
  },
  {
    key: "notes",
    label: "Notes",
    icon: StickyNote,
    desc: "Private context for your team, kept off the receipt.",
    render: NotesSection,
  },
];

export function OrderEditScreen({ order, eventName, onBack, onView, onSaved }) {
  const { ref } = useOrderSettings();
  const [config, setConfig] = useState(() => ({
    name: order.name || "",
    email: order.email || "",
    ticket: order.ticket || "",
    price: Number(order.price) || 0,
    quantity: Number(order.quantity) || 1,
    total: Number(order.total) || 0,
    stripeSessionId: order.stripeSessionId || "",
    stripePaymentIntentId: order.stripePaymentIntentId || "",
    note: order.note || "",
  }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(config);
  const { leave, dialog } = useUnsavedGuard(Object.keys(saved).some((key) => key !== "totalMode" && String(config[key]) !== String(saved[key])));

  const save = async () => {
    const email = (config.email || "").trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      toast.error("Enter a valid email address.");
      return;
    }
    const patch = {
      name: (config.name || "").trim(),
      email,
      ...(order.lines.length > 1
        ? {}
        : {
            ticket: (config.ticket || "").trim() || "General Admission",
            price: Number(config.price) || 0,
            quantity: Math.max(1, Math.round(Number(config.quantity) || 1)),
          }),
      total: round2(config.total),
      stripeSessionId: (config.stripeSessionId || "").trim(),
      stripePaymentIntentId: (config.stripePaymentIntentId || "").trim(),
      note: config.note || "",
    };
    setSaving(true);
    const ok = await updateOrder(order.id, patch);
    if (!ok) {
      setSaving(false);
      toast.error("Couldn't save the order.");
      return;
    }
    await addOrderEvent({
      orderId: order.id,
      projectId: order.projectId,
      type: "edited",
      summary: "Order details edited",
    });
    setSaving(false);
    setConfig({ ...config, ...patch });
    setSaved({ ...config, ...patch });
    toast.success("Order saved.");
    onSaved?.(order.id, patch);
  };

  return (
    <EditorShell
      back={{ label: "All Orders", onClick: () => leave(onBack) }}
      title={ref(order.id)}
      badges={
        <>
          <StatusPill status={order.displayStatus} map={ORDER_STATUS_MAP} />
          <Badge variant="neutral">{currency(order.total, order.currency)}</Badge>
        </>
      }
      meta={`${order.name || "Unnamed buyer"} · ${eventName || "Unknown event"} · Placed ${formatDateTime(order.createdAt)}`}
      actions={
        <>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => leave(onView)}
          >
            <Eye className="h-4 w-4" /> View Order
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving}
            onClick={save}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        </>
      }
      nav={SECTIONS}
      defaultSection={SECTIONS[0].key}
      after={dialog}
    >
      {({ activeItem }) => {
        const Body = activeItem.render;
        return <Body record={order} config={config} setConfig={setConfig} />;
      }}
    </EditorShell>
  );
}

export default OrderEditScreen;
