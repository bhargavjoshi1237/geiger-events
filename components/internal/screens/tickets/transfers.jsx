"use client";

import React from "react";
import { CircleDollarSign, Inbox, Repeat } from "lucide-react";

import {
  Field,
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";

import { useProjectCurrency } from "../orders/use_project_currency";
import { SettingsScreen } from "./settings_kit";
import { TransferList } from "./transfer_list";
import { NumField as Num } from "./controls";
import { defaultTransferConfig, FEE_TYPE_OPTIONS } from "./constants";

// --- Edit sections -----------------------------------------------------------
// settings_kit renders each as an element, never calls it.

function TransfersSection({ config, set }) {
  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          icon={Repeat}
          title="Enable transfers"
          description="Lets buyers hand their ticket to someone else from their account. The new holder gets a new ticket code, and the old one stops working."
          checked={!!config.enabled}
          onCheckedChange={(v) => set({ enabled: v })}
        />
        <SettingRow
          title="Require approval"
          description="Each transfer waits for you under Requests before it takes effect."
          checked={!!config.requireApproval}
          onCheckedChange={(v) => set({ requireApproval: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

function TransferFeesSection({ config, set }) {
  const code = useProjectCurrency();
  const feeType = config.feeType || "none";

  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Transfer fee">
          <Select
            value={feeType}
            onValueChange={(v) => set({ feeType: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FEE_TYPE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {feeType !== "none" ? (
          <Num
            label={feeType === "percent" ? "Fee percentage" : "Fee amount"}
            value={config.feeAmount ?? 0}
            onChange={(v) => set({ feeAmount: v })}
            unit={feeType === "percent" ? "%" : code.toUpperCase()}
          />
        ) : null}
        <Num
          fullWidth
          className="sm:col-span-2"
          label="Transfer deadline"
          hint="Transfers close this many days before the event."
          value={config.deadlineDays ?? 2}
          onChange={(v) => set({ deadlineDays: v })}
          unit="days"
        />
      </div>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "transfers",
    label: "Ticket transfers",
    icon: Repeat,
    desc: "Whether buyers can hand their ticket to someone else. A rule under Anti-scalping & Resale wins over this.",
    render: TransfersSection,
  },
  {
    key: "fees",
    label: "Fees & deadline",
    icon: CircleDollarSign,
    desc: "What a transfer costs, and how late one can be made.",
    render: TransferFeesSection,
  },
  {
    key: "requests",
    label: "Requests",
    icon: Inbox,
    desc: "Transfers buyers have made, and the ones waiting for you.",
    render: TransferList,
  },
];

export function TransfersScreen() {
  return (
    <SettingsScreen
      module="transfer"
      title="Transfers"
      description="Whether buyers can hand their tickets to someone else. This counts for every event that hasn't chosen for itself. Selling tickets on isn't available."
      defaultConfig={defaultTransferConfig}
      sections={SECTIONS}
    />
  );
}

export default TransfersScreen;
