"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { EditorSections } from "@/components/internal/shared/editor_shell";
import { ScreenHeader, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { useProject } from "@/context/project-context";
import { getSetting, upsertSetting } from "@/lib/supabase/ticketing_settings";

import { LoadingArea } from "@geiger/ui";
// A reusable project-global settings screen for a single Tickets module. Fetches
// the module's config on mount, holds it locally, and persists the whole config
// bag on Save. Each feature supplies its default config + a Form render-prop.
//
//   <SettingsScreen module="earlybird" title="Early-bird Sales" … Form={Form} />
//   // Form receives { config, set, save, saving }; set(patch) edits locally.
//
// Pass `sections` ([{ key, label, icon, desc, render }]) instead of `Form` for
// the event-editor layout — content on the left, section nav on the right.
//
// `validate(config)` returns why the config can't be saved, or "".
//
// `children` render below the form (for a settings screen that also hosts a list
// — e.g. Refunds' request inbox), receiving the loaded config.
export function SettingsScreen({
  module,
  title,
  description,
  defaultConfig,
  Form,
  sections,
  children,
  validate,
}) {
  const { projectId } = useProject();
  const [config, setConfig] = useState(() =>
    typeof defaultConfig === "function" ? defaultConfig() : { ...defaultConfig },
  );
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [saving, setSaving] = useState(false);

  const base = useMemo(
    () =>
      typeof defaultConfig === "function"
        ? defaultConfig()
        : { ...defaultConfig },
    [defaultConfig],
  );

  useEffect(() => {
    let alive = true;
    getSetting(projectId, module).then((res) => {
      if (!alive) return;
      // Merge saved config over defaults so new keys always have a value.
      setConfig({ ...base, ...(res?.config || {}) });
      setLoadFailed(Boolean(projectId) && !res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, module, base, attempt, setLoadFailed]);

  const set = (patch) => setConfig((c) => ({ ...c, ...patch }));

  const save = async (next) => {
    const payload = next === undefined ? config : next;
    const problem = validate?.(payload);
    if (problem) {
      toast.error(problem);
      return false;
    }
    if (next !== undefined) setConfig(next);
    setSaving(true);
    const res = await upsertSetting(projectId, module, payload);
    setSaving(false);
    if (!res) {
      toast.error("Couldn't save your settings. Try again.");
      return false;
    }
    toast.success("Settings saved.");
    return true;
  };

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title={title}
        description={description}
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving || loading || loadFailed}
            onClick={() => save()}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save Changes"}
          </Button>
        }
      />

      {loadFailed ? (
        <LoadError what="these settings" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel />
      ) : sections?.length ? (
        <EditorSections nav={sections} defaultSection={sections[0].key}>
          {({ activeItem }) => {
            // Rendered as an element, not called — sections own their own hooks.
            const Body = activeItem.render;
            return <Body config={config} set={set} save={save} saving={saving} />;
          }}
        </EditorSections>
      ) : (
        <div className="space-y-6">
          <Form config={config} set={set} save={save} saving={saving} />
          {typeof children === "function" ? children(config) : children}
        </div>
      )}
    </MainScreenWrapper>
  );
}

export default SettingsScreen;
