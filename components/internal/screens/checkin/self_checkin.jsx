"use client";

import React from "react";
import { UserCheck } from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { CheckinSettingsScreen } from "./checkin_kit";
import { EventLinkCard } from "./event_link_card";
import { SelfPoster } from "./self_poster";

export function SelfCheckinScreen() {
  return (
    <CheckinSettingsScreen
      title="Self Check-in"
      description="Guests scan a poster at the entrance, then check in with the code on their own ticket."
      icon={UserCheck}
      feature="selfCheckin"
      enableLabel="Self check-in"
      enableHint="Let guests check in on their own phone, at the events you turn it on for."
    >
      {({ slice, set, enabled }) =>
        !enabled ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-subtle px-6 py-12">
            <p className="text-center text-sm text-text-secondary">
              Turn on Self check-in to choose how guests check themselves in.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <EventLinkCard
              title="Entrance poster"
              description="Self check-in is open from the start of the event's day until six the morning after it ends."
              flag={{ key: "checkin", field: "selfCheckin", title: "On for this event", description: "Save this screen first if you just turned Self check-in on for the project." }}
            >
              {(event) => <SelfPoster event={event} />}
            </EventLinkCard>
            <SectionCard title="Options" description="These apply to every event that uses self check-in.">
              <SettingsList>
                <SettingRow
                  title="Require QR code"
                  description="Off also lets guests type their ticket number and the email they booked with."
                  checked={slice.requireQr}
                  onCheckedChange={(v) => set({ requireQr: v })}
                />
                <SettingRow
                  title="Seat and venue after check-in"
                  description="Show guests their seat and the venue. Off only shows that they're in."
                  checked={slice.confirmScreen}
                  onCheckedChange={(v) => set({ confirmScreen: v })}
                />
              </SettingsList>
              <p className="mt-3 text-xs text-text-tertiary">Events that ask staff to check ID send guests to staff instead.</p>
            </SectionCard>
          </div>
        )
      }
    </CheckinSettingsScreen>
  );
}

export default SelfCheckinScreen;
