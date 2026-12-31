"use client";

import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CardRulesFields } from "@geiger/pay/react";
import { Button } from "@geiger/ui/button";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { SectionCard } from "@/components/internal/shared/screen_kit";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { LoadError } from "@/components/internal/screens/settings/push/shared";
import { useCardRules } from "./use_card_rules";

// `provider` is who takes the project's cards, for a page where that can change.
export function CardRulesCard({ projectId, provider }) {
  const rules = useCardRules(projectId);
  useUnsavedGuard(rules.dirty);

  async function save() {
    if (await rules.save()) toast.success("Card rules saved.");
  }

  let body;
  if (rules.loading) body = <LoadingArea label="Loading card rules" />;
  else if (rules.error) body = <LoadError title="Couldn't load card rules" error={rules.error} onRetry={rules.retry} />;
  else body = <CardRulesFields value={rules.draft} onChange={rules.setDraft} provider={provider || rules.provider} disabled={!rules.canManage || rules.saving} />;

  return (
    <SectionCard
      title="Card rules"
      description="Which cards you take, and what has to match before a card is charged. Used by every event in this project unless the event sets its own."
      action={
        rules.canManage ? (
          <Button
            size="sm"
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={!rules.dirty || rules.saving}
            onClick={save}
          >
            {rules.saving ? <Loader2 className="animate-spin" /> : null}
            Save Changes
          </Button>
        ) : null
      }
    >
      {body}
    </SectionCard>
  );
}
