"use client";

import { useState } from "react";
import { CreditCard, Mail, Tag, Loader2 } from "lucide-react";

import {
  EditorSectionHeader,
  Field,
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { IconInput } from "@/components/internal/shared/icon_input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useCardRules } from "@/components/internal/screens/tickets/payments/use_card_rules";
import { useEventConfig, useReportEdits } from "@/lib/events/use-event-config";

import { EventCardRules } from "./event_card_rules";

const DEFAULT_PAYMENTS = {
  enabled: true,
  currency: "usd",
  statementDescriptor: "",
  supportEmail: "",
};

const CURRENCIES = [
  { value: "usd", label: "USD: US Dollar" },
  { value: "eur", label: "EUR: Euro" },
  { value: "gbp", label: "GBP: British Pound" },
  { value: "cad", label: "CAD: Canadian Dollar" },
  { value: "aud", label: "AUD: Australian Dollar" },
];

export function PaymentsSection({ event, headerItem }) {
  const [payments, setPayments, savePayments, saving] = useEventConfig(
    event,
    "payments",
    DEFAULT_PAYMENTS,
  );
  const rules = useCardRules(event?.projectId, event?.id);
  useReportEdits(rules.dirty);
  const [descTouched, setDescTouched] = useState(false);
  const setField = (key) => (value) =>
    setPayments({ ...payments, [key]: value });

  const descriptor = payments.statementDescriptor || "";
  const descriptorTooLong = descriptor.length > 22;
  const busy = saving || rules.saving;

  // The rules are kept apart from the event, so they save first and a refusal there leaves both unsaved.
  async function save() {
    if (rules.dirty && !(await rules.save())) return;
    await savePayments(payments, { successMsg: "Payment settings saved." });
  }

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Payments"}
        description={
          headerItem?.desc ||
          "Configure how buyers pay for tickets to this event."
        }
        action={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={busy || descriptorTooLong}
            onClick={save}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? "Saving…" : "Save"}
          </Button>
        }
      />

      <SectionCard title="Ticket payments">
        <SettingsList>
          <SettingRow
            icon={CreditCard}
            title="Accept online payments"
            description="Buyers pay in the ticket window on your event page, through Stripe. Free tickets never need this."
            checked={payments.enabled}
            onCheckedChange={setField("enabled")}
          />
        </SettingsList>

        {payments.enabled ? (
          <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <Field label="Currency">
              <Select
                value={payments.currency || "usd"}
                onValueChange={setField("currency")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Support email"
              hint="Shown on receipts if a buyer needs help."
            >
              <IconInput
                icon={Mail}
                type="email"
                value={payments.supportEmail || ""}
                onChange={(e) => setField("supportEmail")(e.target.value)}
                placeholder="support@yourorg.com"
              />
            </Field>
            <Field
              label="Statement descriptor"
              hint="Up to 22 characters, shown on the buyer's card statement."
              className="sm:col-span-2"
            >
              <IconInput
                icon={Tag}
                wrapperClassName="max-w-xs"
                className="w-full"
                maxLength={22}
                value={descriptor}
                onChange={(e) => {
                  setDescTouched(true);
                  setField("statementDescriptor")(e.target.value);
                }}
                placeholder={event?.name?.slice(0, 22) || "Your event name"}
              />
              {descTouched && descriptorTooLong ? (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                  Keep it to 22 characters or fewer.
                </p>
              ) : null}
            </Field>
          </div>
        ) : null}
      </SectionCard>

      {event?.projectId && payments.enabled ? <EventCardRules rules={rules} /> : null}
    </div>
  );
}

export default PaymentsSection;
