"use client";

import React from "react";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { mergeValues, fillTags } from "@/lib/messaging/render";
import { CampaignSettingsScreen } from "./campaigns_kit";
import { TagList } from "./tag_list";

export function PersonalizationScreen() {
  return (
    <CampaignSettingsScreen title="Personalization" description="How your emails greet people, and the tags that fill in their details." feature="personalization">
      {({ slice, set }) => (
        <>
          <SectionCard title="Greeting and sign-off" description="Added to emails that have &quot;Start with your greeting&quot; turned on.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Greeting" hint={`Someone with no name sees: ${fillTags(slice.greeting, mergeValues({ fallbackName: slice.fallbackName })) || "nothing"}`}>
                <Input value={slice.greeting} onChange={(e) => set({ greeting: e.target.value })} placeholder="Hi {{first_name}}," className="bg-surface-card" />
              </Field>
              <Field label="When there's no name" hint="Used wherever a name tag has nothing to show.">
                <Input value={slice.fallbackName} onChange={(e) => set({ fallbackName: e.target.value })} placeholder="there" className="bg-surface-card" />
              </Field>
            </div>
            <Field label="Sign-off" className="mt-4">
              <Textarea rows={3} value={slice.signOff} onChange={(e) => set({ signOff: e.target.value })} placeholder={"See you soon,\nThe team"} className="bg-surface-card" />
            </Field>
          </SectionCard>
          <SectionCard title="Tags" description="Each one is replaced with the person's own details when a message is sent. To show a part of an email only to some people, pick a contact tag on that block.">
            <TagList />
          </SectionCard>
        </>
      )}
    </CampaignSettingsScreen>
  );
}

export default PersonalizationScreen;
