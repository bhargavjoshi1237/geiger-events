"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { getCardRules, saveCardRules } from "@/lib/pay/client";

// Card rules being edited: a project's, or with an eventId that event's own, where a null draft means it follows its project.
export function useCardRules(projectId, eventId = null) {
  const [state, setState] = useState({ loading: true });
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    getCardRules(projectId, eventId).then((result) => {
      if (!alive) return;
      if (result.error) {
        setState({ loading: false, error: result.error });
        return;
      }
      const saved = eventId ? result.eventRules : result.rules;
      setState({ loading: false, saved, projectRules: result.rules, provider: result.cardProvider, canManage: result.canManage });
      setDraft(saved);
    });
    return () => {
      alive = false;
    };
  }, [projectId, eventId, attempt]);

  const retry = () => {
    setState({ loading: true });
    setAttempt((count) => count + 1);
  };

  // Resolves to false when nothing was saved, so the screen keeps the draft.
  async function save() {
    setSaving(true);
    const result = await saveCardRules(projectId, draft, eventId);
    setSaving(false);
    if (result.error) {
      toast.error(result.error.message || "Couldn't save the card rules.");
      return false;
    }
    setState((current) => ({ ...current, saved: draft }));
    return true;
  }

  const dirty = !state.loading && !state.error && JSON.stringify(draft) !== JSON.stringify(state.saved);
  return { ...state, draft, setDraft, dirty, saving, save, retry };
}
