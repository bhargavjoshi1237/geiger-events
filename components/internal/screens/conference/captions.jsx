"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Captions, Eye, EyeOff, FileText, Loader2, Plus, Trash2, Upload } from "lucide-react";

import {
  ActionMenu, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@geiger/ui";
import { EmptyState, Field, LoadError, ScreenHeader, StatusPill } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { downloadFile } from "@/components/internal/screens/registrations/csv";
import { useProject } from "@/context/project-context";
import { CAPTION_LANGUAGES, MAX_CAPTION_CHARS, languageName, mediaFile } from "@/lib/live/captions";
import { callJson } from "@/lib/messaging/post_json";
import { conferenceApi } from "@/lib/supabase/conference";
import { getConnections } from "@/lib/supabase/message_sends";
import { getCaptionText, listCaptions } from "@/lib/supabase/rooms";
import { CaptionConnection } from "./caption_settings";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";
const STATES = {
  queued: { label: "Sending", variant: "neutral", dotClass: "bg-[#737373]" },
  processing: { label: "Being made", variant: "neutral", dotClass: "bg-[#737373]" },
  ready: { label: "Ready", variant: "success", dotClass: "bg-emerald-400" },
  failed: { label: "Failed", variant: "danger", dotClass: "bg-red-400" },
};
const fileName = (name) => (name || "captions").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "captions";
const minutes = (seconds) => (seconds ? `${Math.max(1, Math.round(seconds / 60))} min` : "");

// Captions for videos that play from a file, made by the project's own AssemblyAI account or uploaded.
export function CaptionsTranscriptionScreen() {
  const { projectId } = useProject();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    const [captions, recordings, broadcasts, connections] = await Promise.all([listCaptions(projectId), conferenceApi.list(projectId, "recording"), conferenceApi.list(projectId, "simulive"), getConnections(projectId)]);
    return captions && recordings && broadcasts && connections ? { captions, videos: [...recordings, ...broadcasts], connection: connections.assemblyai || null } : null;
  }, [projectId]);
  const refresh = useCallback(async () => {
    const next = await load();
    if (next) setData(next);
  }, [load]);
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    load().then((next) => {
      if (!alive) return;
      setFailed(!next);
      setData(next);
    });
    return () => {
      alive = false;
    };
  }, [projectId, load]);
  const working = data?.captions.some((c) => c.status === "queued" || c.status === "processing");
  useEffect(() => {
    if (!working) return undefined;
    const timer = setInterval(refresh, 20_000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  const act = async (body, said) => {
    const res = await callJson("/api/conference/captions", { body });
    if (res.error) return toast.error(res.error);
    if (said) toast.success(said);
    return refresh();
  };
  const remove = async (c, name) => {
    if (await confirm({ title: `Delete the captions of ${name}?`, description: "People watching stop seeing them. This can't be undone.", action: "Delete", destructive: true })) await act({ id: c.id, action: "delete" }, "Deleted.");
  };
  const save = async (c, name, kind) => {
    const text = await getCaptionText(c.id);
    if (!text) return toast.error("Couldn't load the captions. Try again.");
    if (kind === "vtt") downloadFile(`${fileName(name)}.vtt`, text.vtt, "text/vtt");
    else downloadFile(`${fileName(name)}.txt`, text.transcript, "text/plain");
  };

  const header = (
    <ScreenHeader
      title="Captions & Transcription"
      description="Captions for recordings and broadcasts that play from a video file. YouTube and Vimeo make their own; for a live room, turn captions on in Zoom, Meet, Teams or YouTube."
      actions={data ? <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add captions</Button> : null}
    />
  );
  if (failed) return <MainScreenWrapper>{header}<LoadError what="captions" onRetry={() => { setFailed(false); load().then((next) => { setFailed(!next); setData(next); }); }} /></MainScreenWrapper>;
  if (!data) return <MainScreenWrapper>{header}<div className="flex justify-center rounded-xl border border-border bg-surface-subtle py-16"><LogoLoading size={48} label="Loading captions" /></div></MainScreenWrapper>;

  const byId = new Map(data.videos.map((v) => [v.id, v]));
  return (
    <MainScreenWrapper>
      {header}
      <CaptionConnection projectId={projectId} connection={data.connection} onChange={refresh} />
      {data.captions.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-card">
          {data.captions.map((c) => {
            const name = byId.get(c.recording_id)?.name || "Deleted video";
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="truncate text-sm font-medium text-foreground">{name}</p>
                  <p className="text-xs text-text-secondary">
                    {[c.language ? languageName(c.language) : "", c.source === "file" ? "Uploaded file" : "AssemblyAI", c.words ? `${c.words.toLocaleString("en-US")} words` : "", minutes(c.seconds), c.status === "ready" && !c.shown ? "Hidden from viewers" : ""].filter(Boolean).join(" · ")}
                  </p>
                  {c.status === "failed" ? <p className="mt-1 text-xs text-text-secondary">{c.error}</p> : null}
                </div>
                <StatusPill status={c.status} map={STATES} />
                <ActionMenu
                  label={`Actions for ${name}`}
                  items={[
                    ...(c.status === "ready" ? [
                      { label: "Download captions (.vtt)", icon: Captions, onSelect: () => save(c, name, "vtt") },
                      { label: "Download transcript (.txt)", icon: FileText, onSelect: () => save(c, name, "txt") },
                      c.shown ? { label: "Hide from viewers", icon: EyeOff, onSelect: () => act({ id: c.id, action: "hide" }, "Viewers don't see them any more.") } : { label: "Show to viewers", icon: Eye, onSelect: () => act({ id: c.id, action: "show" }, "Viewers can turn them on.") },
                    ] : []),
                    { label: "Delete", icon: Trash2, variant: "destructive", onSelect: () => remove(c, name) },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      ) : <EmptyState icon={Captions} title="No captions yet" description="Add captions to a recording or broadcast. Viewers can turn them on in the player." />}
      {adding ? <AddCaptions videos={data.videos} connected={Boolean(data.connection)} onClose={() => setAdding(false)} onDone={() => { setAdding(false); refresh(); }} /> : null}
      {dialog}
    </MainScreenWrapper>
  );
}

function AddCaptions({ videos, connected, onClose, onDone }) {
  const usable = videos.filter((v) => mediaFile(v.config?.videoUrl));
  const [recordingId, setRecordingId] = useState(usable[0]?.id || "");
  const [language, setLanguage] = useState("");
  const [busy, setBusy] = useState("");
  const input = useRef(null);
  const send = async (name, body) => {
    setBusy(name);
    const res = await callJson("/api/conference/captions", { body: { recordingId, language, ...body } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    toast.success(name === "start" ? "AssemblyAI is working on it. This list updates by itself." : "Captions added.");
    return onDone();
  };
  const upload = async (file) => {
    if (!file) return;
    if (file.size > MAX_CAPTION_CHARS) return toast.error("The file is too large to be captions.");
    await send("upload", { action: "upload", text: await file.text() });
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="bg-background">
        <DialogHeader>
          <DialogTitle>Add captions</DialogTitle>
          <DialogDescription>{usable.length ? "Make them with AssemblyAI, or upload a caption file you already have." : "None of your recordings or broadcasts play from a direct https link to a video file, so there's nothing to caption here."}</DialogDescription>
        </DialogHeader>
        {usable.length ? (
          <div className="space-y-4">
            <Field label="Video" hint={usable.length < videos.length ? "Videos on YouTube, Vimeo and other sites aren't listed." : undefined}>
              <Select value={recordingId} onValueChange={setRecordingId}>
                <SelectTrigger aria-label="Video"><SelectValue /></SelectTrigger>
                <SelectContent>{usable.map((v) => <SelectItem key={v.id} value={v.id}>{v.name || "Untitled video"}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Language spoken">
              <Select value={language || "auto"} onValueChange={(v) => setLanguage(v === "auto" ? "" : v)}>
                <SelectTrigger aria-label="Language spoken"><SelectValue /></SelectTrigger>
                <SelectContent>{CAPTION_LANGUAGES.map(([code, label]) => <SelectItem key={code || "auto"} value={code || "auto"}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <p className="text-xs text-text-secondary">{connected ? "AssemblyAI downloads the video from its link and charges your account for its length. The link has to open without signing in." : "Connect AssemblyAI on this screen to have captions made for you."}</p>
          </div>
        ) : null}
        <DialogFooter>
          <input ref={input} type="file" accept=".vtt,.srt" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          {usable.length ? (
            <>
              <Button variant="outline" className={outline} disabled={Boolean(busy)} onClick={() => input.current?.click()}>{busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Upload .vtt or .srt</Button>
              <Button className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={Boolean(busy) || !connected} onClick={() => send("start", { action: "start" })}>{busy === "start" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Make captions</Button>
            </>
          ) : <Button variant="outline" className={outline} onClick={onClose}>Close</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default CaptionsTranscriptionScreen;
