"use client";

import React from "react";
import { ScanLine } from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { CheckinSettingsScreen, RowSelect } from "./checkin_kit";
import { EventLinkCard } from "./event_link_card";
import { REENTRY_OPTIONS } from "./constants";

export function CheckinAppScreen() {
  return (
    <CheckinSettingsScreen
      title="Check-in App"
      description="The scanner your staff open on their own phones to let guests in."
      icon={ScanLine}
      feature="checkinApp"
      enableLabel="Check-in app"
      enableHint="Off stops every staff code from checking guests in, at all of this project's events."
    >
      {({ slice, set }) => (
        <>
          <EventLinkCard
            title="Open the scanner"
            description="Send this address to your staff. It asks for an access code from Staff Scanning Roles."
            path={(event) => `/checkin/${event.id}`}
            note="Open it once on every device while it has signal, so it keeps working if the connection drops."
          />

          <SectionCard title="Allowed methods" description="How staff can admit a guest. An event can switch either one off for itself.">
            <SettingsList>
              <SettingRow
                title="QR scan"
                description="Scan the attendee’s ticket QR with the device camera."
                checked={slice.methods?.qr}
                onCheckedChange={(v) => set({ methods: { ...slice.methods, qr: v } })}
              />
              <SettingRow
                title="Manual entry"
                description="Look up by ticket number or name when there’s no code to scan."
                checked={slice.methods?.manual}
                onCheckedChange={(v) => set({ methods: { ...slice.methods, manual: v } })}
              />
            </SettingsList>
          </SectionCard>

          <SectionCard title="Entry policy" description="What happens after someone is admitted.">
            <SettingsList>
              <SettingRow
                title="Re-entry"
                description="Whether a guest who has left can come back in, with their code, wristband or badge."
                control={
                  <RowSelect
                    value={slice.reentry}
                    onChange={(v) => set({ reentry: v })}
                    options={REENTRY_OPTIONS}
                  />
                }
              />
              <SettingRow
                title="Offline caching"
                description="Cache the guest list on the device so scanning works without signal."
                checked={slice.offlineCache}
                onCheckedChange={(v) => set({ offlineCache: v })}
              />
            </SettingsList>
          </SectionCard>
        </>
      )}
    </CheckinSettingsScreen>
  );
}

export default CheckinAppScreen;
