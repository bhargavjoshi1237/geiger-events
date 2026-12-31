"use client";

import { normalizeCardRules } from "@geiger/pay";
import { CardRulesFields } from "@geiger/pay/react";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { SectionCard, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { LoadError } from "@/components/internal/screens/settings/push/shared";

// The event's own card rules, or a switch to give it some. `rules` comes from useCardRules; the section's Save button saves it.
export function EventCardRules({ rules }) {
  if (rules.loading) return <LoadingArea panel label="Loading card rules" />;
  if (rules.error) return <LoadError title="Couldn't load card rules" error={rules.error} onRetry={rules.retry} />;

  const own = Boolean(rules.draft);
  const locked = !rules.canManage || rules.saving;
  return (
    <SectionCard title="Card rules" description="Which cards you take, and what has to match before a card is charged.">
      <SettingsList>
        <SettingRow
          title="Use different card rules for this event"
          description={
            rules.canManage
              ? "Off follows the project's rules, under Tickets, Payments & Methods."
              : "Only organization owners can change card rules."
          }
          checked={own}
          disabled={locked}
          onCheckedChange={(on) => rules.setDraft(on ? rules.saved || normalizeCardRules(rules.projectRules) : null)}
        />
      </SettingsList>
      {own ? (
        <div className="mt-4 border-t border-border pt-4">
          <CardRulesFields value={rules.draft} onChange={rules.setDraft} provider={rules.provider} disabled={locked} />
        </div>
      ) : null}
    </SectionCard>
  );
}
