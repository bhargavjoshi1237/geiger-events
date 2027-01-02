"use client";

import React from "react";
import { FileText, Hand, Receipt, Zap } from "lucide-react";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { RecordsScreen } from "./records_kit";
import { Segmented } from "./controls";

const KINDS = [
  {
    value: "profile",
    label: "Invoice profile",
    defaultConfig: {
      generation: "manual",
      businessName: "",
      address: "",
      businessId: "",
      prefix: "INV",
      receiptFooter: "",
    },
  },
];

function summarize(r) {
  const c = r.config || {};
  return `${c.generation === "auto" ? "Auto" : "Manual"} · prefix ${c.prefix || "INV"}`;
}

// --- Edit sections ----------------------------------------------------------
// records_kit renders each as an element, never calls it.

function InvoicesSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <div className="grid gap-4">
        <Field
          label="Generation"
          hint="Automatic emails an invoice with every paid order. Manual waits until you send one, or the buyer opens it in their account."
        >
          <Segmented
            className="w-fit"
            value={config.generation || "manual"}
            onChange={(v) => set({ generation: v })}
            options={[
              { value: "manual", label: "Manual", icon: Hand },
              { value: "auto", label: "Automatic", icon: Zap },
            ]}
          />
        </Field>
        <Field label="Invoice prefix" hint="Leads the invoice number.">
          <Input
            value={config.prefix || ""}
            onChange={(e) => set({ prefix: e.target.value.toUpperCase() })}
            placeholder="INV"
            className="w-full uppercase"
          />
        </Field>
        <Field label="Business name" hint="Who the invoice is from. Your organisation's name when empty.">
          <Input
            value={config.businessName || ""}
            onChange={(e) => set({ businessName: e.target.value })}
            placeholder="e.g. Harbour Events Ltd"
            className="w-full"
          />
        </Field>
        <Field label="Business address" hint="Printed under the name.">
          <Textarea
            rows={3}
            value={config.address || ""}
            onChange={(e) => set({ address: e.target.value })}
            placeholder="Street, city, postal code, country"
          />
        </Field>
        <Field label="Business / VAT ID" hint="Printed on every invoice. The tax number from Taxes is used when this is empty.">
          <Input
            value={config.businessId || ""}
            onChange={(e) => set({ businessId: e.target.value })}
            placeholder="e.g. GB123456789"
            className="w-full"
          />
        </Field>
      </div>
    </SectionCard>
  );
}

function ReceiptsSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <Field
        label="Receipt footer"
        hint="Shown at the bottom of every invoice and receipt."
      >
        <Textarea
          rows={3}
          value={config.receiptFooter || ""}
          onChange={(e) => set({ receiptFooter: e.target.value })}
          placeholder="Thanks for your order! Questions? support@yourorg.com"
        />
      </Field>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "invoices",
    label: "Invoices",
    icon: FileText,
    desc: "Generated for buyers who need one for expenses.",
    render: InvoicesSection,
  },
  {
    key: "receipts",
    label: "Receipts",
    icon: Receipt,
    desc: "What prints at the bottom of every receipt.",
    render: ReceiptsSection,
  },
];

export function InvoiceProfilesScreen() {
  return (
    <RecordsScreen
      module="invoice_profile"
      title="Invoices & Receipts"
      description="Reusable invoice and receipt profiles. Attach one to an event, or switch it on for every event."
      singular="invoice profile"
      icon={FileText}
      kinds={KINDS}
      summarize={summarize}
      sections={SECTIONS}
      allEvents={{ single: true, hint: "Counts at every event that hasn't attached its own profile." }}
    />
  );
}

export default InvoiceProfilesScreen;
