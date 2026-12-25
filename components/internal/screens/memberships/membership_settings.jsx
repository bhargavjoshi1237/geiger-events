"use client";

import React from "react";
import { BadgeCheck, DoorOpen, RefreshCw, StickyNote } from "lucide-react";

import { Field, SettingsList, SettingRow } from "@/components/internal/shared/screen_kit";
import { Textarea } from "@geiger/ui/textarea";

import { SettingsScreen } from "../tickets/settings_kit";
import { defaultMembershipConfig } from "../tickets/constants";

function JoiningSection({ config, set }) {
  return (
    <SettingsList>
      <SettingRow
        icon={BadgeCheck}
        title="Enable memberships"
        description="Plans can only be bought while this is on. People who already have one keep it."
        checked={!!config.enabled}
        onCheckedChange={(v) => set({ enabled: v })}
      />
      <SettingRow
        title="Public join"
        description="Let people buy a plan in the members portal, once they have an order or a membership with you. The money goes to your connected Stripe account."
        checked={!!config.publicJoin}
        onCheckedChange={(v) => set({ publicJoin: v })}
      />
    </SettingsList>
  );
}

function RenewalSection({ config, set }) {
  return (
    <SettingsList>
      <SettingRow
        icon={RefreshCw}
        title="Auto-renew"
        description="Charge the member's card again when a monthly or yearly plan ends, until they or you stop it. While off, the membership ends and they can buy it again. One-time plans never end. Applies to plans bought from now on."
        checked={!!config.autoRenew}
        onCheckedChange={(v) => set({ autoRenew: v })}
      />
    </SettingsList>
  );
}

function NotesSection({ config, set }) {
  return (
    <Field label="Internal note" hint="Optional context for your team.">
      <Textarea
        rows={3}
        value={config.note || ""}
        onChange={(e) => set({ note: e.target.value })}
        placeholder="e.g. Members get 10% off all tickets and early access."
      />
    </Field>
  );
}

const SECTIONS = [
  {
    key: "joining",
    label: "Joining",
    icon: DoorOpen,
    desc: "Whether memberships are on for this project, and how people join.",
    render: JoiningSection,
  },
  {
    key: "renewal",
    label: "Renewal",
    icon: RefreshCw,
    desc: "What happens when a paid period ends.",
    render: RenewalSection,
  },
  {
    key: "notes",
    label: "Notes",
    icon: StickyNote,
    desc: "Context for your team — never shown to members.",
    render: NotesSection,
  },
];

export function MembershipSettingsScreen() {
  return (
    <SettingsScreen
      module="membership"
      title="Membership Settings"
      description="How people join and how plans renew. Build the plans themselves under Membership Plans."
      defaultConfig={defaultMembershipConfig}
      sections={SECTIONS}
    />
  );
}

export default MembershipSettingsScreen;
