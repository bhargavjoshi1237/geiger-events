"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileUp, Loader2, Trash2 } from "lucide-react";

import { Button, LogoLoading } from "@geiger/ui";
import { fileSize } from "@/lib/conference/file_rules";
import { callJson } from "@/lib/messaging/post_json";
import { createClient } from "@/lib/supabase/client";
import { listRecordFiles } from "@/lib/supabase/conference_links";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";

// Files for one speaker, author or partner, from either side. Kept private; each download gets its own short link.
export function RecordFiles({ record, who = "They" }) {
  const input = useRef(null);
  const [files, setFiles] = useState(null);
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    listRecordFiles(record.id).then((rows) => alive && setFiles(rows || []));
    return () => {
      alive = false;
    };
  }, [record.id, version]);

  const call = (body) => callJson("/api/conference/files", { body: { recordId: record.id, ...body } });
  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("upload");
    const started = await call({ action: "start", name: file.name, size: file.size, type: file.type, purpose: "document" });
    const sent = started.error ? started : (await createClient().storage.from(started.upload.bucket).uploadToSignedUrl(started.upload.path, started.upload.token, file, { contentType: file.type || "application/octet-stream" })).error ? { error: "The upload was cut off. Try again." } : await call({ action: "finish", id: started.file.id });
    setBusy("");
    if (sent.error) return toast.error(sent.error);
    toast.success("File added.");
    setVersion((v) => v + 1);
  };
  const act = async (action, file) => {
    setBusy(file.id);
    const res = await call({ action, id: file.id });
    setBusy("");
    if (res.error) return toast.error(res.error);
    if (action === "open") window.location.assign(res.url);
    else setVersion((v) => v + 1);
  };

  if (!files) return <div className="py-6"><LogoLoading size={36} label="Loading files" /></div>;
  return (
    <div className="space-y-3">
      {files.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{f.name}</p>
                <p className="text-xs text-text-secondary">{fileSize(Number(f.size) || 0)}, {f.uploaded_by === "guest" ? `${who} sent it` : "added by your team"}</p>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Download ${f.name}`} disabled={Boolean(busy)} onClick={() => act("open", f)}><Download className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" aria-label={`Delete ${f.name}`} disabled={Boolean(busy)} onClick={() => act("remove", f)}>{busy === f.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-text-secondary">No files yet.</p>}
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={upload} />
      <Button variant="outline" size="sm" className={outline} disabled={Boolean(busy)} onClick={() => input.current?.click()}>{busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Add a file</Button>
      <p className="text-xs text-text-tertiary">They can download what you add from their own page.</p>
    </div>
  );
}
