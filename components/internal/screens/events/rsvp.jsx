"use client";

import React from "react";
import { Loader2, UserPlus, CalendarClock } from "lucide-react";

import {
  EditorSectionHeader,
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { EventSavedContext, useEventConfig } from "@/lib/events/use-event-config";
import { DEFAULT_RSVP, takesRsvp } from "@/lib/events/rsvp/rules";
import { useEventAccess } from "@/lib/events/use-event-access";
import { WaitlistRulesDialog } from "@/components/internal/screens/registrations/waitlist_rules_dialog";
import { EventDatePicker } from "./date_time_fields";

export function RsvpOptionsSection({ event, headerItem, onCommit }) {
  const [stored, setRsvp, saveRsvp, saving] = useEventConfig(event, "rsvp", DEFAULT_RSVP);
  const rsvp = { ...DEFAULT_RSVP, ...stored };
  const { canEdit } = useEventAccess(event?.id);
  const sells = !takesRsvp(event);

  const [rulesOpen, setRulesOpen] = React.useState(false);
  const mirrorSaved = React.useContext(EventSavedContext);
  const cap = Number(event?.capacity) || 0;
  const limitCapacity = cap > 0;
  const [maxDraft, setMaxDraft] = React.useState(cap || 100);
  const [capSeed, setCapSeed] = React.useState(cap);
  if (cap !== capSeed) {
    setCapSeed(cap);
    setMaxDraft(cap || 100);
  }
  const commitCapacity = (value) =>
    onCommit?.({ capacity: Math.max(0, Number(value) || 0) });
  const toggleLimit = (on) => commitCapacity(on ? maxDraft || 100 : 0);

  const commit = (key) => (value) => saveRsvp({ ...rsvp, [key]: value });
  const draft = (key) => (value) => setRsvp({ ...rsvp, [key]: value });

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "RSVP Options"}
        description={
          headerItem?.desc ||
          "Let attendees respond to your event. Set how RSVPs are collected, capped, and confirmed."
        }
      />

      {sells ? (
        <p className="rounded-lg border border-border bg-surface-card px-4 py-3 text-sm text-text-secondary">
          This event has tickets or bookings, so guests go through checkout instead of an RSVP. Approval, the waitlist and the rule about one
          waitlist entry still apply.
        </p>
      ) : null}
      <fieldset disabled={!canEdit} className="contents">
      <SettingsList>
        <SettingRow
          title="Take RSVPs"
          description="Show an RSVP button on the event page. Turn it off to stop new answers."
          checked={rsvp.enabled}
          onCheckedChange={commit("enabled")}
        />
      </SettingsList>

      {rsvp.enabled ? (
        <>
          <SectionCard
            title="Responses"
            description="What people can do when they respond."
          >
            <SettingsList>
              <SettingRow
                title='Allow "Maybe" responses'
                description="Undecided guests don't take a place until they say yes."
                checked={rsvp.allowMaybe}
                onCheckedChange={commit("allowMaybe")}
              />
              <SettingRow
                title="Require approval"
                description="Manually approve each RSVP before it's confirmed."
                checked={rsvp.requireApproval}
                onCheckedChange={commit("requireApproval")}
              />
              <SettingRow
                title="Allow changes & cancellations"
                description="Guests can change their answer from the link in their email, until the deadline."
                checked={rsvp.allowChanges}
                onCheckedChange={commit("allowChanges")}
              />
              <SettingRow
                icon={CalendarClock}
                title="RSVP deadline"
                description="RSVPs close at the end of this day, in the event's time zone. Leave empty for no deadline."
                control={
                  <EventDatePicker
                    value={rsvp.deadline}
                    onChange={(v) => commit("deadline")(v)}
                  />
                }
              />
            </SettingsList>
          </SectionCard>

          <SectionCard
            title="Capacity & waitlist"
            description="Cap attendance and handle overflow."
          >
            <SettingsList>
              <SettingRow
                title="Limit capacity"
                description="Cap the total number of attendees (shared with ticketing)."
                checked={limitCapacity}
                onCheckedChange={toggleLimit}
              />
              {limitCapacity ? (
                <SettingRow
                  title="Maximum attendees"
                  description="RSVPs and ticket sales stop once this is reached."
                  control={
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={maxDraft}
                      aria-label="Maximum attendees"
                      onChange={(e) => setMaxDraft(Number(e.target.value))}
                      onBlur={() => commitCapacity(maxDraft)}
                      className="w-24 tabular-nums"
                    />
                  }
                />
              ) : null}
              <SettingRow
                title="Enable waitlist"
                description="Guests can join a waitlist from the event page once it's full or sold out."
                checked={rsvp.waitlist}
                onCheckedChange={commit("waitlist")}
              />
              {rsvp.waitlist ? (
                <SettingRow
                  title="Waitlist rules"
                  description="Card holds, automatic promotion and how long people have to claim a place."
                  control={
                    <Button variant="outline" size="sm" onClick={() => setRulesOpen(true)}>
                      Edit Rules
                    </Button>
                  }
                />
              ) : null}
              {rsvp.waitlist ? (
                <SettingRow
                  title="One entry per guest on the waitlist"
                  description="Someone who is already waiting can't register or buy a ticket again with the same email address."
                  checked={rsvp.blockWaitlistedRebook}
                  onCheckedChange={commit("blockWaitlistedRebook")}
                />
              ) : null}
            </SettingsList>
          </SectionCard>

          <SectionCard
            title="Guests"
            description="Whether attendees can bring others."
          >
            <SettingsList>
              <SettingRow
                icon={UserPlus}
                title="Allow plus-ones"
                description="Let attendees bring additional guests with their RSVP."
                checked={rsvp.allowGuests}
                onCheckedChange={commit("allowGuests")}
              />
              {rsvp.allowGuests ? (
                <SettingRow
                  title="Max guests per RSVP"
                  description="How many extra people each attendee can bring."
                  control={
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={20}
                      value={rsvp.maxGuests}
                      aria-label="Max guests per RSVP"
                      onChange={(e) => draft("maxGuests")(Math.min(20, Number(e.target.value)))}
                      onBlur={() => saveRsvp()}
                      className="w-24 tabular-nums"
                    />
                  }
                />
              ) : null}
              {rsvp.allowGuests ? (
                <SettingRow
                  title="Collect guest names"
                  description="Ask for the name of each additional guest."
                  checked={rsvp.collectGuestNames}
                  onCheckedChange={commit("collectGuestNames")}
                />
              ) : null}
            </SettingsList>
          </SectionCard>

          <SectionCard
            title="Visibility & confirmations"
            description="What attendees see and receive."
          >
            <SettingsList>
              <SettingRow
                title="Show who's going"
                description="Show how many are going on the public page, and the first name and initial of guests who agree to be listed."
                checked={rsvp.showGuestList}
                onCheckedChange={commit("showGuestList")}
              />
              <SettingRow
                title="Send confirmation email"
                description="Email each guest their place, with a link to change it. Waitlist and approval emails are always sent."
                checked={rsvp.sendConfirmation}
                onCheckedChange={commit("sendConfirmation")}
              />
            </SettingsList>
          </SectionCard>

          <div className="flex justify-end">
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={saving}
              onClick={() => saveRsvp(undefined, { successMsg: "RSVP options saved." })}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {saving ? "Saving…" : "Save RSVP Options"}
            </Button>
          </div>
        </>
      ) : null}
      </fieldset>

      {rulesOpen ? (
        <WaitlistRulesDialog
          event={event}
          open
          onOpenChange={setRulesOpen}
          onSaved={(_, rules) => mirrorSaved?.({ waitlistRules: rules })}
        />
      ) : null}
    </div>
  );
}

export default RsvpOptionsSection;
