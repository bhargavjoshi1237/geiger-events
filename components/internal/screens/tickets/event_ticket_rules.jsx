"use client";

import React, { useEffect, useState } from "react";
import {
  Timer,
  Heart,
  KeyRound,
  Armchair,
  Users,
  Package,
  Layers,
  ArrowRight,
  CalendarClock,
  Repeat,
} from "lucide-react";

import {
  EditorSectionHeader,
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import { useProject } from "@/context/project-context";
import { useEventConfig } from "@/lib/events/use-event-config";
import { applySaleDefaults } from "@/lib/events/sale_defaults";
import { listRecords } from "@/lib/supabase/ticketing";
import { getSetting } from "@/lib/supabase/ticketing_settings";

// An event's own answer to each project-wide ticket feature, stored under `ticketRules`. No answer means the project's setting counts (lib/events/sale_defaults.js).
// `module` is the project setting behind a feature; `tab` is where the event configures it (shown by `showIf` in event_sections.js).
const RULES = [
  {
    key: "earlybird",
    module: "earlybird",
    tab: "earlybird",
    icon: Timer,
    title: "Early-bird pricing",
    description: "Discount the ticket price during a limited window.",
  },
  {
    key: "donation",
    module: "donation",
    tab: "donation",
    icon: Heart,
    title: "Donations",
    description: "Let buyers add a donation at checkout.",
  },
  {
    key: "accessCode",
    tab: "accesscode",
    icon: KeyRound,
    title: "Access-code tickets",
    description: "Hide tickets behind a code buyers unlock on the page.",
  },
  {
    key: "reservedSeating",
    tab: "reserved",
    icon: Armchair,
    title: "Reserved seating",
    description: "Hold back a block of tickets from public sale.",
  },
  {
    key: "groupPurchase",
    module: "group_purchase",
    tab: "group",
    icon: Users,
    title: "Group purchasing",
    description: "Buy a block and dispense a ticket to each attendee's email.",
  },
  {
    key: "bundles",
    tab: "bundles",
    icon: Package,
    title: "Bundles",
    description: "Sell several tickets together as one purchase. Project bundles are offered when this event sells every ticket in them.",
  },
  {
    key: "releases",
    tab: "releases",
    icon: Layers,
    title: "Batched releases",
    description: "Split tickets into waves, on dates, after sell-outs, or by hand.",
  },
  {
    key: "paymentPlan",
    module: "payment_plan",
    icon: CalendarClock,
    title: "Payment plans",
    description: "Let buyers pay a deposit now and the rest later. The terms are set under Tickets, in Payment Plans.",
  },
  {
    key: "transfer",
    module: "transfer",
    icon: Repeat,
    title: "Ticket transfers",
    description: "Let buyers hand their ticket to someone else. The terms are set under Tickets, in Transfers.",
  },
];

// Which of those features the project has switched on, by module.
function useProjectFeatures() {
  const { projectId } = useProject();
  const [on, setOn] = useState({});
  useEffect(() => {
    let alive = true;
    const modules = RULES.map((r) => r.module).filter(Boolean);
    Promise.all(modules.map((m) => getSetting(projectId, m))).then((all) => {
      if (alive) setOn(Object.fromEntries(modules.map((m, i) => [m, Boolean(all[i]?.config?.enabled)])));
    });
    return () => {
      alive = false;
    };
  }, [projectId]);
  return on;
}

// Whether project bundles sell at this event, worked out the way checkout does. Only matters while the event hasn't decided for itself.
function useProjectBundles(event) {
  const { projectId } = useProject();
  const [records, setRecords] = useState([]);
  useEffect(() => {
    let alive = true;
    listRecords(projectId, "bundle").then((rows) => alive && setRecords((rows ?? []).filter((r) => r.active)));
    return () => {
      alive = false;
    };
  }, [projectId]);
  const sale = applySaleDefaults({ id: event?.id, tickets: event?.tickets, ticketRules: {} }, { records: { bundle: records } });
  return Boolean(sale?.ticketRules?.bundles);
}

export function TicketRulesSection({ event, headerItem, onNavigate }) {
  const [rules, , save] = useEventConfig(event, "ticketRules", {});

  const features = useProjectFeatures();
  const projectBundles = useProjectBundles(event);
  const project = { ...features, bundles: projectBundles };

  const toggle = (key, value) =>
    save(
      { ...rules, [key]: value },
      { successMsg: value ? "On for this event." : "Off for this event." },
    );
  const followProject = (key) => {
    const { [key]: _own, ...rest } = rules;
    save(rest, { successMsg: "This event follows the project setting again." });
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Ticket Rules"}
        description={
          headerItem?.desc ||
          "Choose the ticketing features this event uses. One you turn on here gets its own tab where you set it up."
        }
      />
      <SectionCard
        title="Features"
        description="What you choose here wins over the project's setting for this event."
      >
        <SettingsList>
          {RULES.map((r) => {
            const own = typeof rules[r.key] === "boolean";
            const on = own ? rules[r.key] : Boolean(project[r.module || r.key]);
            return (
              <SettingRow
                key={r.key}
                icon={r.icon}
                title={r.title}
                description={!own && on ? `${r.description} On because the project has it on.` : r.description}
                control={
                  <div className="flex items-center gap-2">
                    {own && (r.module || project[r.key]) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => followProject(r.key)}
                        className="hidden text-muted-foreground sm:inline-flex"
                      >
                        Use Project Setting
                      </Button>
                    ) : null}
                    {own && on && r.tab && onNavigate ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onNavigate(r.tab)}
                        className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                      >
                        Configure <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                    <Switch
                      checked={on}
                      onCheckedChange={(v) => toggle(r.key, v)}
                      aria-label={`${on ? "Turn off" : "Turn on"} ${r.title}`}
                    />
                  </div>
                }
              />
            );
          })}
        </SettingsList>
      </SectionCard>
    </div>
  );
}

export default TicketRulesSection;
