"use client";

import React from "react";
import { Monitor } from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
  Field,
} from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import { CheckinSettingsScreen, RowSelect } from "./checkin_kit";
import { EventLinkCard } from "./event_link_card";
import { KIOSK_MODE_OPTIONS } from "./constants";

export function KioskModeScreen() {
  return (
    <CheckinSettingsScreen
      title="Kiosk Mode"
      description="A full-screen page for a tablet or kiosk at the entrance, where guests help themselves."
      icon={Monitor}
      feature="kiosk"
      enableLabel="Kiosk mode"
      enableHint="Allow a self-service screen, at the events you turn it on for."
    >
      {({ slice, set, enabled }) =>
        !enabled ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-subtle px-6 py-12">
            <p className="text-center text-sm text-text-secondary">
              Turn on Kiosk mode to set up the self-service screen.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <EventLinkCard
              title="Open the kiosk"
              description="Open this address on the kiosk device. It asks for a kiosk access code from Staff Scanning Roles."
              flag={{ key: "checkinDoorKiosk", field: "kiosk", title: "On for this event", description: "Save this screen first if you just turned Kiosk mode on for the project." }}
              path={(event) => `/kiosk/${event.id}`}
              note="Checking in keeps working if the connection drops. Registering and buying need a connection."
            />

            <SectionCard title="Device">
              <SettingsList>
                <SettingRow
                  title="How guests scan"
                  description="With a handheld scanner plugged in, or with the tablet's own camera."
                  control={
                    <RowSelect
                      value={slice.mode}
                      onChange={(v) => set({ mode: v })}
                      options={KIOSK_MODE_OPTIONS}
                    />
                  }
                />
              </SettingsList>
              <div className="mt-4">
                <Field label="Welcome message" hint="Shown while nobody is using the kiosk.">
                  <Input
                    value={slice.idleMessage || ""}
                    maxLength={200}
                    onChange={(e) => set({ idleMessage: e.target.value })}
                    placeholder="Tap anywhere to begin"
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard title="What guests can do">
              <SettingsList>
                <SettingRow
                  title="Check in"
                  description="Guests scan their ticket or find their name. Events that ask staff to check ID send guests to staff instead."
                  checked={slice.actions?.checkin}
                  onCheckedChange={(v) => set({ actions: { ...slice.actions, checkin: v } })}
                />
                <SettingRow
                  title="Register"
                  description="Guests sign up at the kiosk, even when the event page is private or locked."
                  checked={slice.actions?.register}
                  onCheckedChange={(v) => set({ actions: { ...slice.actions, register: v } })}
                />
                <SettingRow
                  title="Get a ticket"
                  description="Free tickets, and paid ones by card on the guest's phone. Needs Door sales, with Card (Stripe), on for the event."
                  checked={slice.actions?.buy}
                  onCheckedChange={(v) => set({ actions: { ...slice.actions, buy: v } })}
                />
              </SettingsList>
            </SectionCard>
          </div>
        )
      }
    </CheckinSettingsScreen>
  );
}

export default KioskModeScreen;
