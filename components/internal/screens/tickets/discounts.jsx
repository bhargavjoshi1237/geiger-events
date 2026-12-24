"use client";

import React from "react";
import {
  Keyboard,
  Percent,
  Receipt,
  Ticket,
  Wand2,
} from "lucide-react";

import {
  Field,
  SectionCard,
} from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useProjectCurrency } from "../orders/use_project_currency";
import { RecordsScreen } from "./records_kit";
import { Segmented, NumField as Num } from "./controls";
import { DiscountRuleEditor } from "./discount_rule_editor";
import {
  couponSummary,
  defaultCouponConfig,
  normalizeCoupon,
  ruleValueLabel,
} from "@/lib/events/discount_rules";

const KINDS = [
  {
    value: "coupon",
    label: "Coupon",
    defaultConfig: defaultCouponConfig(),
  },
  {
    value: "group",
    label: "Group rule",
    defaultConfig: {},
    retired: true,
  },
  {
    value: "earlybird",
    label: "Early-bird rule",
    defaultConfig: {},
    retired: true,
  },
  {
    value: "affiliate",
    label: "Affiliate code",
    defaultConfig: {},
    retired: true,
  },
];

// Kinds checkout never applied, and where the working version is set.
const RETIRED = {
  group: "Group discounts are set under Tickets → Group Purchasing.",
  earlybird: "Early-bird prices are set under Tickets → Early-bird Sales.",
  affiliate: "To track a partner's sales, give them a coupon of their own.",
};

const summarize = (r, code) => (r.kind === "coupon" ? couponSummary(r.config || {}, code) : "Not used at checkout");

// --- Edit sections ----------------------------------------------------------
// records_kit renders each as an element, never calls it. Each kind carries its
// own small set of fields, so the one section branches on `record.kind`.

// A coupon has three distinct layers, kept apart because they answer different
// questions:
//
//   Coupon       — the code, and the BASE discount used when no rule matches.
//   Eligibility  — gates. Failing one rejects the code outright; it never
//                  quietly falls back to a smaller discount.
//   Rules        — an ordered list deciding HOW MUCH the code gives. Top match
//                  wins, so the organiser drags the most specific rule up.
//
// Which TICKETS a code works on is not set here — coupons are ticked onto
// individual tickets from the event's Tickets tab, which is what keeps a code
// from leaking onto every ticket in the event.
function CouponSection({ config, setConfig }) {
  const currency = useProjectCurrency();
  const c = normalizeCoupon(config);
  const set = (patch) => setConfig({ ...c, ...patch });

  return (
    <div className="space-y-6">
      <SectionCard
        title="Coupon"
        description="A code buyers type at checkout. Tick it onto a ticket from the event's Tickets tab — that is what makes it redeemable."
      >
        <div className="space-y-4">
          <Field label="Code">
            <Input
              value={c.code || ""}
              onChange={(e) => set({ code: e.target.value })}
              placeholder="SAVE10"
              className="uppercase"
            />
          </Field>
          <Field
            label="Base discount"
            hint="What the code gives when no rule below matches."
          >
            <div className="flex items-center gap-2">
              <Select
                value={c.discountType}
                onValueChange={(v) => set({ discountType: v })}
              >
                <SelectTrigger className="flex-[3_1_0%]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">% off</SelectItem>
                  <SelectItem value="flat">{currency.toUpperCase()} off</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type="number"
                min={0}
                value={c.value ?? 0}
                onChange={(e) => set({ value: Number(e.target.value) || 0 })}
                className="tabular-nums flex-[7_1_0%]"
              />
            </div>
          </Field>
          {c.discountType === "flat" ? (
            <Field
              label="Flat applies"
              hint="Once against the order, or once for every ticket bought."
            >
              <Segmented
                value={c.applyPer}
                onChange={(v) => set({ applyPer: v })}
                options={[
                  { value: "order", label: "Once per order", icon: Receipt },
                  { value: "ticket", label: "Per ticket", icon: Ticket },
                ]}
              />
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Num
              label="Usage Limit"
              hint="0 = unlimited."
              value={c.usageLimit ?? 0}
              onChange={(v) => set({ usageLimit: v })}
              unit="uses"
              fullWidth
            />
            <Field label="Max discount" hint="Blank = uncapped.">
              <Input
                type="number"
                min={0}
                className="tabular-nums"
                value={c.maxDiscount ?? ""}
                onChange={(e) =>
                  set({
                    maxDiscount:
                      e.target.value === "" ? null : Number(e.target.value) || 0,
                  })
                }
              />
            </Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Eligibility"
        description="When the code works at all. Fail one of these and the buyer is told the code doesn't apply — it never falls back to a smaller discount."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Min. tickets" hint="Blank = any quantity.">
            <Input
              type="number"
              min={0}
              className="tabular-nums"
              value={c.minQty ?? ""}
              onChange={(e) =>
                set({
                  minQty:
                    e.target.value === "" ? null : Number(e.target.value) || 0,
                })
              }
            />
          </Field>
          <Field label="Max. tickets" hint="Blank = no upper bound.">
            <Input
              type="number"
              min={0}
              className="tabular-nums"
              value={c.maxQty ?? ""}
              onChange={(e) =>
                set({
                  maxQty:
                    e.target.value === "" ? null : Number(e.target.value) || 0,
                })
              }
            />
          </Field>
          <Field label="Valid from" hint="Blank = live immediately.">
            <Input
              type="datetime-local"
              value={c.validFrom || ""}
              onChange={(e) => set({ validFrom: e.target.value })}
            />
          </Field>
          <Field label="Valid until" hint="Blank = never expires.">
            <Input
              type="datetime-local"
              value={c.validUntil || ""}
              onChange={(e) => set({ validUntil: e.target.value })}
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        title="Discount Rules"
        description="How much the code gives, by quantity and by date. Rules are checked top-down and the first match wins — drag the most specific one to the top."
      >
        <DiscountRuleEditor
          rules={c.rules}
          onChange={(rules) => set({ rules })}
          baseLabel={ruleValueLabel(c, currency)}
          currency={currency}
        />
      </SectionCard>
    </div>
  );
}

function DiscountSection({ record, config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  if (record.kind === "coupon") {
    return <CouponSection config={config} setConfig={setConfig} />;
  }

  return (
    <SectionCard bare>
      <p className="text-sm text-text-secondary">
        Checkout doesn&apos;t use this kind of rule. {RETIRED[record.kind]} You can delete this one.
      </p>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "discount",
    label: "Discount",
    icon: Percent,
    desc: "What the code gives, and who can use it.",
    render: DiscountSection,
  },
];

export function DiscountsScreen() {
  const code = useProjectCurrency();
  return (
    <RecordsScreen
      module="discount"
      title="Discounts & Codes"
      description="Coupon codes buyers type at checkout. Create them here, then switch them on for an event and tick the tickets they work on."
      singular="discount"
      icon={Percent}
      kinds={KINDS}
      summarize={(r) => summarize(r, code)}
      sections={SECTIONS}
    />
  );
}

export default DiscountsScreen;
