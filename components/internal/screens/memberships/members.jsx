"use client";

import React, { useEffect, useState } from "react";
import { BadgeCheck, CircleUser, Gift, Loader2, Users } from "lucide-react";
import { toast } from "sonner";

import { RecordsScreen } from "../tickets/records_kit";
import { formatDate } from "../tickets/constants";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { listRecords } from "@/lib/supabase/ticketing";
import {
  ENTITLEMENT_ITEMS,
  durationLabel,
  entitlementExpiry,
  entitlementSummary,
  normalizeEntitlements,
  optionSummary,
} from "@/lib/memberships/entitlements";
import {
  createMemberRecord,
  listMemberRecords,
  softDeleteMemberRecord,
  stopMemberRenewal,
  updateMemberRecord,
} from "@/lib/supabase/memberships";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";

const KINDS = [
  {
    value: "member",
    label: "Member",
    defaultConfig: () => ({
      email: "",
      membershipId: null,
      planName: "",
      status: "Active",
      startedAt: new Date().toISOString(),
      expiresAt: null,
    }),
  },
];

const MEMBER_DATA = {
  list: listMemberRecords,
  create: createMemberRecord,
  update: updateMemberRecord,
  remove: softDeleteMemberRecord,
};

function summarize(record) {
  const config = record.config || {};
  const plan = config.planName || "No plan";
  const contact = config.email || "No email";
  const timing = config.expiresAt
    ? `${config.renewalFailed ? "renewal payment failed, ends" : config.autoRenew ? "renews" : config.status === "Expired" ? "expired" : "expires"} ${formatDate(config.expiresAt)}`
    : config.startedAt
      ? `since ${formatDate(config.startedAt)}`
      : "not started";
  return `${plan} · ${contact} · ${timing}`;
}

function useMembershipPlans() {
  const { projectId } = useProject();
  const [plans, setPlans] = useState([]);

  useEffect(() => {
    let alive = true;
    listRecords(projectId, "membership").then((rows) => {
      if (alive) setPlans(rows ?? []);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  return plans;
}

function ProfileSection({ config, setConfig }) {
  return (
    <SectionCard bare>
      <Field
        label="Email"
        hint="Has to match the email they sign in to the members portal with, so their discount and access apply."
        htmlFor="member-email"
      >
        <Input
          id="member-email"
          type="email"
          value={config.email || ""}
          onChange={(e) => setConfig({ ...config, email: e.target.value })}
          placeholder="jane@example.com"
        />
      </Field>
    </SectionCard>
  );
}

// A membership bought online that Stripe charges again each period.
function RenewalRow({ id, config }) {
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState(false);

  const stop = async () => {
    setBusy(true);
    const res = await stopMemberRenewal(id);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error || "Couldn't stop the renewal. Check your connection and try again.");
      return;
    }
    setStopped(true);
    toast.success("Renewal stopped. They keep the time they paid for.");
  };

  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{stopped ? "Renewal stopped" : "Renews by card"}</p>
        <p className="mt-0.5 text-xs text-text-secondary">
          {stopped
            ? "They won't be charged again. The membership ends on the date above."
            : config.renewalFailed
              ? "The last renewal payment failed. Stripe tries the card again, and the membership ends if it can't be paid."
              : "Stripe charges the member's card again when this period ends, and moves the date above."}
        </p>
      </div>
      {stopped ? null : (
        <Button variant="outline" size="sm" disabled={busy} onClick={stop} className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Stop renewal
        </Button>
      )}
    </div>
  );
}

function MembershipSection({ record, config, setConfig, active, setActive }) {
  const plans = useMembershipPlans();
  const currentStatus = active
    ? "Active"
    : config.status === "Expired"
      ? "Expired"
      : "Cancelled";

  const setStatus = (status) => {
    setConfig({ ...config, status });
    setActive(status === "Active");
  };

  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan">
          <Select
            value={config.membershipId || "none"}
            onValueChange={(value) => {
              const plan = plans.find((item) => item.id === value);
              setConfig({
                ...config,
                membershipId: value === "none" ? null : value,
                planName: plan?.name || "",
              });
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Pick a plan" />
            </SelectTrigger>
            <SelectContent>
              {plans.length ? (
                plans.map((plan) => (
                  <SelectItem key={plan.id} value={plan.id}>
                    {plan.name}
                  </SelectItem>
                ))
              ) : (
                <SelectItem value="none" disabled>
                  No plans yet
                </SelectItem>
              )}
              {config.membershipId ? null : <SelectItem value="none">No plan</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        <Field
          label="Status"
          hint={config.autoRenew ? "Ending the membership also stops its card payments." : "Set to Expired by itself once the end date passes."}
        >
          <Select value={currentStatus} onValueChange={setStatus}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Active">Active</SelectItem>
              <SelectItem value="Expired">Expired</SelectItem>
              <SelectItem value="Cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
        <Field label="Member since" hint="The date this membership started.">
          <p className="pt-1.5 text-sm text-text-secondary">
            {formatDate(config.startedAt)}
          </p>
        </Field>
        <Field label="Expires" hint="Leave empty for a lifetime membership.">
          <Input
            type="date"
            value={(config.expiresAt || "").slice(0, 10)}
            onChange={(e) =>
              setConfig({
                ...config,
                expiresAt: e.target.value
                  ? new Date(e.target.value).toISOString()
                  : null,
              })
            }
          />
        </Field>
      </div>

      {config.autoRenew ? <RenewalRow id={record.id} config={config} /> : null}
    </SectionCard>
  );
}

function AccessSection({ config }) {
  const plans = useMembershipPlans();
  const plan = plans.find((item) => item.id === config.membershipId) || null;

  if (!plan) {
    return (
      <SectionCard bare>
        <p className="text-sm text-text-secondary">
          This member is not on a plan yet. Pick one under Membership.
        </p>
      </SectionCard>
    );
  }

  const entitlements = normalizeEntitlements(plan.config);
  const attached = ENTITLEMENT_ITEMS.filter(
    (item) => entitlements[item.key].mode !== "none",
  );

  if (!attached.length) {
    return (
      <SectionCard bare>
        <p className="text-sm text-text-secondary">
          <span className="font-medium text-foreground">{plan.name}</span> does not
          attach anything yet. Add benefits under Membership Plans.
        </p>
      </SectionCard>
    );
  }

  return (
    <SectionCard bare>
      <p className="mb-5 text-sm text-text-secondary">
        Granted by <span className="font-medium text-foreground">{plan.name}</span>.
      </p>
      <div className="divide-y divide-border rounded-lg border border-border">
        {attached.map((item) => {
          const entitlement = entitlements[item.key];
          const expiry = entitlementExpiry(config.startedAt, entitlement.duration);
          const extras = optionSummary(item, entitlement);
          return (
            <div key={item.key} className="space-y-1.5 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">{item.label}</p>
                <p className="text-xs text-text-secondary">
                  {expiry
                    ? `Until ${formatDate(expiry)}`
                    : durationLabel(entitlement.duration)}
                </p>
              </div>
              <p className="text-xs text-text-secondary">
                {entitlementSummary(entitlement)}
              </p>
              {extras.length ? (
                <p className="text-xs text-text-tertiary">{extras.join(" · ")}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "profile",
    label: "Profile",
    icon: CircleUser,
    desc: "Who this member is and how to contact them.",
    render: ProfileSection,
  },
  {
    key: "membership",
    label: "Membership",
    icon: BadgeCheck,
    desc: "Which plan they hold, their status, and how long it lasts.",
    render: MembershipSection,
  },
  {
    key: "access",
    label: "Access",
    icon: Gift,
    desc: "What their plan unlocks, resolved against the day they joined.",
    render: AccessSection,
  },
];

export function MembersScreen() {
  return (
    <RecordsScreen
      module="membership_member"
      title="Members"
      description="People on your membership plans. Those who buy online appear here by themselves; you can also add someone and give them a plan."
      singular="member"
      icon={Users}
      kinds={KINDS}
      summarize={summarize}
      sections={SECTIONS}
      data={MEMBER_DATA}
    />
  );
}

export default MembersScreen;
