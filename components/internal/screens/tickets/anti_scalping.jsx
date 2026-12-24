"use client";

import React from "react";
import { IdCard, Repeat, ShieldAlert, UserCheck } from "lucide-react";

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

import { RecordsScreen } from "./records_kit";
import { NumField as Num } from "./controls";
import {
  defaultResaleRuleConfig,
  TRANSFER_POLICY_OPTIONS,
} from "./constants";

const KINDS = [
  {
    value: "resale_rule",
    label: "Rule",
    defaultConfig: defaultResaleRuleConfig,
  },
];

const policyLabel = (value) =>
  TRANSFER_POLICY_OPTIONS.find((o) => o.value === value)?.label || value;

// List-card summary line: "Name-locked · organizer-approval transfers".
function summarize(r) {
  const c = r.config || {};
  const parts = [];
  if (c.nameLockRequired) parts.push("Name-locked");
  parts.push(`${(policyLabel(c.transferPolicy) || "").toLowerCase()} transfers`);
  if (Number(c.maxPerBuyer) > 0) parts.push(`up to ${c.maxPerBuyer} per buyer`);
  if (c.identityCheck) parts.push("ID at the door");
  return parts.join(" · ");
}

// --- Edit sections ----------------------------------------------------------
// records_kit renders each as an element, never calls it.

function OwnershipSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          icon={UserCheck}
          title="Require name lock"
          description="Tickets stay with the buyer: no transfers and no name changes."
          checked={!!config.nameLockRequired}
          onCheckedChange={(v) => set({ nameLockRequired: v })}
        />
        <SettingRow
          icon={IdCard}
          title="ID check at entry"
          description="Asks your staff to check that the holder's ID matches the ticket. They do the checking."
          checked={!!config.identityCheck}
          onCheckedChange={(v) => set({ identityCheck: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

function ResaleSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Transfer policy">
          <Select
            value={config.transferPolicy || "off"}
            onValueChange={(v) => set({ transferPolicy: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TRANSFER_POLICY_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Num
          label="Max per buyer"
          hint="Across all of one email address's orders. 0 = no limit."
          value={config.maxPerBuyer ?? 0}
          onChange={(v) => set({ maxPerBuyer: v })}
          unit="tickets"
        />
      </div>
      <p className="mt-4 text-sm text-text-secondary">
        Buyers can&apos;t resell tickets on Geiger Events, so there is no resale price to cap.
      </p>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "ownership",
    label: "Ownership",
    icon: UserCheck,
    desc: "Bind tickets to a buyer so they can't be freely resold.",
    render: OwnershipSection,
  },
  {
    key: "resale",
    label: "Transfers & limits",
    icon: Repeat,
    desc: "Whether buyers can hand tickets on, and how many one buyer can get.",
    render: ResaleSection,
  },
];

export function AntiScalpingScreen() {
  return (
    <RecordsScreen
      module="resale_rule"
      title="Anti-scalping & Resale"
      description="Reusable rules that curb scalping: name locks, transfers and limits per buyer. Attach one to an event, or switch it on for every event."
      singular="rule"
      icon={ShieldAlert}
      kinds={KINDS}
      summarize={summarize}
      sections={SECTIONS}
      allEvents={{ single: true, hint: "Counts at every event that hasn't attached its own rule." }}
    />
  );
}

export default AntiScalpingScreen;
