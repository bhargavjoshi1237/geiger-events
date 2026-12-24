"use client";

import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileUp, ImagePlus, Loader2, Plus, Trash2, UserRound } from "lucide-react";

import { Button, Input, cn } from "@geiger/ui";
import { fileSize } from "@/lib/conference/file_rules";
import { callJson } from "@/lib/messaging/post_json";
import { createClient } from "@/lib/supabase/client";

export const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";

export function Section({ title, hint, action, children }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface-subtle p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {hint ? <p className="max-w-prose text-sm text-text-secondary">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function LabeledField({ label, hint, htmlFor, children }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">{label}</label>
      {children}
      {hint ? <p className="text-xs text-text-tertiary">{hint}</p> : null}
    </div>
  );
}

// Sends one form request (a picture) from a personal page.
export async function sendForm(path, form) {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}${path}`, { method: "POST", body: form });
    const json = await res.json().catch(() => ({}));
    return res.ok ? json : { error: json.error || "That didn't save. Try again." };
  } catch {
    return { error: "Couldn't reach the server. Check your connection and try again." };
  }
}

export function PhotoField({ photo, label = "Choose a photo", path, onSaved, square = false }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const form = new FormData();
    form.append("photo", file);
    setBusy(true);
    const res = await sendForm(path, form);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success("Picture saved.");
    onSaved(res);
  };
  return (
    <div className="flex items-center gap-4">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className={cn("h-20 w-20 shrink-0 object-cover ring-1 ring-border", square ? "rounded-lg bg-white object-contain" : "rounded-full")} />
      ) : (
        <span className={cn("flex h-20 w-20 shrink-0 items-center justify-center bg-surface-card text-text-tertiary ring-1 ring-border", square ? "rounded-lg" : "rounded-full")}><UserRound className="h-7 w-7" /></span>
      )}
      <div className="space-y-1">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={choose} />
        <Button type="button" variant="outline" className={outline} disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {photo ? "Replace" : label}</Button>
        <p className="text-xs text-text-tertiary">JPG, PNG or WebP, up to 4 MB.</p>
      </div>
    </div>
  );
}

// Files on a personal page. They go straight to storage, so the server only signs and confirms them.
export function FileList({ files, path, onChange, purpose = "slides", empty = "Nothing here yet." }) {
  const input = useRef(null);
  const [busy, setBusy] = useState("");

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("upload");
    const started = await callJson(path, { body: { action: "start", name: file.name, size: file.size, type: file.type, purpose } });
    if (started.error) {
      setBusy("");
      return toast.error(started.error);
    }
    const { error } = await createClient().storage.from(started.upload.bucket).uploadToSignedUrl(started.upload.path, started.upload.token, file, { contentType: file.type || "application/octet-stream" });
    const done = error ? { error: "The upload was cut off. Try again." } : await callJson(path, { body: { action: "finish", id: started.file.id } });
    setBusy("");
    if (done.error) return toast.error(done.error);
    toast.success("File sent.");
    onChange(done.files);
  };
  const act = async (action, file) => {
    setBusy(file.id);
    const res = await callJson(path, { body: { action, id: file.id } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    if (action === "open") window.location.assign(res.url);
    else onChange(res.files);
  };

  return (
    <div className="space-y-3">
      {files.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{f.name}</p>
                <p className="text-xs text-text-secondary">{fileSize(f.size)}{f.mine ? "" : ", from the organizer"}</p>
              </div>
              <Button type="button" variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" aria-label={`Download ${f.name}`} disabled={Boolean(busy)} onClick={() => act("open", f)}><Download className="h-4 w-4" /></Button>
              {f.mine ? <Button type="button" variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" aria-label={`Remove ${f.name}`} disabled={Boolean(busy)} onClick={() => act("remove", f)}>{busy === f.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</Button> : null}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-text-secondary">{empty}</p>}
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={upload} />
      <Button type="button" variant="outline" className={cn("h-11 w-full sm:h-9 sm:w-auto", outline)} disabled={Boolean(busy)} onClick={() => input.current?.click()}>{busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} {busy === "upload" ? "Sending…" : "Add a file"}</Button>
    </div>
  );
}

// Named links, one per row.
export function LinkRows({ value, onChange }) {
  const set = (i, key) => (e) => onChange(value.map((r, n) => (n === i ? { ...r, [key]: e.target.value } : r)));
  return (
    <div className="space-y-2">
      {value.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1.5fr_auto]">
          <Input aria-label={`Name of link ${i + 1}`} value={r.label} onChange={set(i, "label")} placeholder="e.g. Brochure" className="col-span-2 h-11 sm:col-span-1" />
          <Input aria-label={`Address of link ${i + 1}`} value={r.url} onChange={set(i, "url")} placeholder="example.com/brochure.pdf" className="h-11" />
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label={`Remove link ${i + 1}`} onClick={() => onChange(value.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {value.length < 12 ? <Button type="button" variant="outline" className={outline} onClick={() => onChange([...value, { label: "", url: "" }])}><Plus className="h-4 w-4" /> Add a link</Button> : null}
    </div>
  );
}
