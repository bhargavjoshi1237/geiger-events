"use client";

import React from "react";
import { DoorOpen } from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { CheckinSettingsScreen } from "./checkin_kit";
import { EventLinkCard } from "./event_link_card";

const METHODS = [
  { key: "cash", title: "Cash", description: "Staff take the cash. The order is saved as paid in cash." },
  { key: "online", title: "Card (Stripe)", description: "The guest scans a code and pays on their phone. The money goes to your connected Stripe account, and the ticket is made once Stripe confirms the payment." },
  { key: "card", title: "Other card terminal", description: "Staff take the payment on a terminal of your own. This app doesn't charge the card; it saves the order as paid by card." },
  { key: "comp", title: "Free of charge", description: "Staff can give a ticket away." },
];

export function DoorSalesScreen() {
  return (
    <CheckinSettingsScreen
      title="Door Sales"
      description="Staff sell tickets at the entrance, at the event's own prices and tax."
      icon={DoorOpen}
      feature="doorSales"
      enableLabel="Door sales"
      enableHint="Let staff sell tickets at the door, at the events you turn it on for."
    >
      {({ slice, set, enabled }) =>
        !enabled ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-subtle px-6 py-12">
            <p className="text-center text-sm text-text-secondary">
              Turn on Door sales to choose how staff sell tickets at the entrance.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <EventLinkCard
              title="Open the door till"
              description="Send this address to your staff. It asks for an access code that can sell, from Staff Scanning Roles."
              flag={{ key: "checkinDoorKiosk", field: "doorSales", title: "On for this event", description: "Save this screen first if you just turned Door sales on for the project." }}
              path={(event) => `/door/${event.id}`}
              note="Selling needs a connection. Tickets with numbered seats are sold from the event's own page."
            />

            <SectionCard title="Ways to pay" description="What staff can choose from.">
              <SettingsList>
                {METHODS.map((m) => (
                  <SettingRow
                    key={m.key}
                    title={m.title}
                    description={m.description}
                    checked={slice.methods?.[m.key]}
                    onCheckedChange={(v) => set({ methods: { ...slice.methods, [m.key]: v } })}
                  />
                ))}
              </SettingsList>
            </SectionCard>

            <SectionCard title="After a sale">
              <SettingsList>
                <SettingRow
                  title="Check the guest in"
                  description="The guest is let in as soon as the ticket is sold."
                  checked={slice.autoCheckin}
                  onCheckedChange={(v) => set({ autoCheckin: v })}
                />
                <SettingRow
                  title="Require an email"
                  description="Staff have to enter an email address. The ticket is sent there."
                  checked={slice.requireEmail}
                  onCheckedChange={(v) => set({ requireEmail: v })}
                />
              </SettingsList>
            </SectionCard>
          </div>
        )
      }
    </CheckinSettingsScreen>
  );
}

export default DoorSalesScreen;
