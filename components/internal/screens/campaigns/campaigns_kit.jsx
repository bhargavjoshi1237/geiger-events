"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { useProject } from "@/context/project-context";
import {
  getCampaignSettings,
  updateCampaignSettings,
} from "@/lib/supabase/campaigns";
import { useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { SENDING_OFF, SENDING_ON } from "@/lib/campaigns/sending";
import { withSettingsDefaults } from "./constants";

import { LogoLoading } from "@geiger/ui";

// Said on every screen that would otherwise send.
export function SendingOff() {
  return SENDING_ON ? null : <p role="status" className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">{SENDING_OFF}</p>;
}

// The Campaigns settings screens: loads the project's settings, hands one part of them to the body, and saves it.
export function CampaignSettingsScreen({ title, description, feature, children }) {
  const { projectId } = useProject();
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [slice, setSlice] = useState(() => withSettingsDefaults({}, feature));
  const [saved, setSaved] = useState(() => withSettingsDefaults({}, feature));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getCampaignSettings(projectId).then((res) => {
      if (!alive) return;
      const next = withSettingsDefaults(res?.config || {}, feature);
      setSlice(next);
      setSaved(next);
      setLoadFailed(Boolean(projectId) && !res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, feature, attempt, setLoadFailed]);

  const set = (patch) => setSlice((s) => ({ ...s, ...patch }));

  const dirty = useMemo(
    () => JSON.stringify(slice) !== JSON.stringify(saved),
    [slice, saved],
  );
  useUnsavedGuard(dirty);

  const save = async () => {
    setSaving(true);
    const prevSaved = saved;
    setSaved(slice);
    const res = await updateCampaignSettings(projectId, { [feature]: slice });
    setSaving(false);
    if (res === false) {
      setSaved(prevSaved);
      toast.error("Couldn't save your changes.");
      return;
    }
    toast.success("Settings saved.");
  };

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title={title}
        description={description}
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={!dirty || saving}
            onClick={save}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save Changes"}
          </Button>
        }
      />

      {loadFailed ? (
        <LoadError what="these settings" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading settings" />
        </div>
      ) : (
        <div className="space-y-6">{children({ slice, set })}</div>
      )}
    </MainScreenWrapper>
  );
}
