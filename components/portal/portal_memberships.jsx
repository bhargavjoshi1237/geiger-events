"use client";
/* eslint-disable @next/next/no-img-element -- portal renders remote Supabase poster URLs; next/image adds no value here */

import React from "react";
import { BadgeCheck, Check, CalendarClock, Loader2, Sparkles } from "lucide-react";

import { EmptyState, StatusPill, ScreenHeader } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { Button } from "@geiger/ui/button";
import { MemberRenewal } from "@/components/internal/screens/memberships/renewal_actions";
import { Card, money, fmtDate, useCountdown, SectionTitle } from "./portal_kit";

const MEMBER_STATUS = {
  Active: { label: "Active", dotClass: "bg-emerald-400" },
  Expired: { label: "Expired", dotClass: "bg-amber-400" },
  Cancelled: { label: "Cancelled", dotClass: "bg-red-400" },
};

const periodSuffix = (p) => (p && p !== "one-time" ? `/${p === "monthly" ? "mo" : p === "yearly" ? "yr" : p}` : "");

function TimeLeft({ dateStr, label }) {
  const p = useCountdown(dateStr);
  if (!p || p.done) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-xs text-muted-foreground">
      <CalendarClock className="h-3.5 w-3.5" />
      {label} in {p.days} {p.days === 1 ? "day" : "days"}
    </span>
  );
}

// What the plan attaches beyond its perk bullets — VOD, room access, event
// perks — each with its scope and how long it lasts.
function Included({ items }) {
  if (!items?.length) return null;
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-border bg-surface-subtle/40 p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-text-tertiary">
        What&apos;s included
      </p>
      {items.map((i) => (
        <div key={i.key} className="space-y-0.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-foreground">{i.label}</span>
            <span className="text-xs text-text-secondary">{i.duration}</span>
          </div>
          {i.extras.length ? (
            <p className="text-xs text-text-tertiary">{i.extras.join(" · ")}</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function HeldCard({ m, onChanged }) {
  // Only a membership that charges the card again renews; any other one ends.
  const label = m.autoRenew ? "Renews" : "Ends";
  return (
    <Card className="overflow-hidden">
      {m.posterUrl ? (
        <div className="-m-4 mb-4">
          <img
            src={m.posterUrl}
            alt=""
            loading="lazy"
            className="aspect-[16/9] w-full object-cover"
          />
        </div>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{m.planName}</p>
          <p className="mt-0.5 text-xs text-text-secondary">
            {m.price > 0 ? money(m.price, m.currency) : "Free"}
            {m.price > 0 ? periodSuffix(m.billingPeriod) : ""}
            {m.discountPercent ? ` · ${m.discountPercent}% member discount` : ""}
          </p>
        </div>
        <StatusPill status={m.status} map={MEMBER_STATUS} />
      </div>

      {m.description ? (
        <p className="mt-3 text-sm text-muted-foreground">{m.description}</p>
      ) : null}

      {m.benefits?.length ? (
        <ul className="mt-3 space-y-1.5">
          {m.benefits.map((b, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {b}
            </li>
          ))}
        </ul>
      ) : null}

      <Included items={m.included} />

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-tertiary">
        {m.startedAt ? <span>{new Date(m.startedAt) > new Date() ? "Starts" : "Since"} {fmtDate(m.startedAt)}</span> : null}
        {m.expiresAt ? <span>· {m.status === "Active" ? label : "Ended"} {fmtDate(m.expiresAt)}</span> : null}
        {m.status === "Active" && m.expiresAt ? <TimeLeft dateStr={m.expiresAt} label={label} /> : null}
      </div>
      {m.status === "Active" ? <MemberRenewal membershipId={m.id} onChanged={onChanged} /> : null}
    </Card>
  );
}

function PlanCard({ plan, paymentsEnabled, busy, onBuy }) {
  const free = plan.price <= 0;
  const disabled = plan.held || busy || (!free && !paymentsEnabled);
  const label = plan.held
    ? "Current plan"
    : free
      ? plan.renewable
        ? "Renew for free"
        : "Join for free"
      : `${plan.renewable ? "Renew" : "Join"} for ${money(plan.price, plan.currency)}${periodSuffix(plan.billingPeriod)}`;

  return (
    <Card className="flex flex-col overflow-hidden">
      {plan.posterUrl ? (
        <div className="-m-4 mb-4">
          <img
            src={plan.posterUrl}
            alt=""
            loading="lazy"
            className="aspect-[16/9] w-full object-cover"
          />
        </div>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{plan.name}</p>
          <p className="mt-0.5 text-sm text-text-secondary">
            <span className="text-base font-semibold text-foreground">
              {free ? "Free" : money(plan.price, plan.currency)}
            </span>
            {!free ? (
              <span className="text-xs text-text-tertiary">{periodSuffix(plan.billingPeriod)}</span>
            ) : null}
            {plan.discountPercent ? ` · ${plan.discountPercent}% off tickets` : ""}
          </p>
        </div>
        {plan.held ? (
          <StatusPill status="Active" map={MEMBER_STATUS} />
        ) : (
          <Sparkles className="h-4 w-4 shrink-0 text-text-tertiary" />
        )}
      </div>

      {plan.description ? (
        <p className="mt-3 text-sm text-muted-foreground">{plan.description}</p>
      ) : null}

      {plan.benefits?.length ? (
        <ul className="mt-3 space-y-1.5">
          {plan.benefits.map((b, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {b}
            </li>
          ))}
        </ul>
      ) : null}

      <Included items={plan.included} />

      <div className="mt-4 flex-1" />
      <Button
        type="button"
        disabled={disabled}
        onClick={() => onBuy(plan)}
        className="w-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : label}
      </Button>
      {!free && !paymentsEnabled && !plan.held ? (
        <p className="mt-2 text-center text-xs text-text-tertiary">
          Online payments aren&apos;t available right now.
        </p>
      ) : null}
    </Card>
  );
}

export function PortalMemberships({
  memberships,
  plans = [],
  paymentsEnabled = false,
  busyPlanId = null,
  onBuy,
  onChanged,
}) {
  const available = (plans || []).filter((p) => !p.held);
  const held = memberships || [];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Memberships"
        description="Your memberships, their benefits and renewal dates — and plans you can join."
      />
      {held.length ? (
        <section>
          <SectionTitle>Your memberships</SectionTitle>
          <div className="space-y-3">
            {held.map((m) => (
              <HeldCard key={m.id} m={m} onChanged={onChanged} />
            ))}
          </div>
        </section>
      ) : null}

      {available.length ? (
        <section>
          <SectionTitle>{held.length ? "Available memberships" : "Join a membership"}</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            {available.map((p) => (
              <PlanCard
                key={p.id}
                plan={p}
                paymentsEnabled={paymentsEnabled}
                busy={busyPlanId === p.id}
                onBuy={onBuy}
              />
            ))}
          </div>
        </section>
      ) : null}

      {!held.length && !available.length ? (
        <EmptyState
          icon={BadgeCheck}
          title="No memberships"
          description="Memberships you hold will appear here. When an organizer offers one, you'll be able to join right from this page."
        />
      ) : null}
    </MainScreenWrapper>
  );
}

export default PortalMemberships;
