"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { Field } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { DialogFooter } from "@geiger/ui/dialog";
import { Textarea } from "@geiger/ui/textarea";
import { MAX_WORDS } from "@/lib/ai_builder/message";
import { AttachButton, FileChips, acceptFiles } from "../ai_builder/composer";

export function AiForm({ busy, setBusy, onBuild, onClose }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState([]);

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() && !files.length) {
      flagField("What are you planning?", "Describe the event, or attach a poster or PDF.");
      return;
    }
    setBusy(true);
    const ok = await onBuild({ text, files });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="What are you planning?" htmlFor="ai-brief" hint="Leave out what you don't know yet. You'll be asked, not guessed for.">
        <Textarea id="ai-brief" rows={6} maxLength={MAX_WORDS} autoFocus value={text} disabled={busy} onChange={(e) => setText(e.target.value)}
          placeholder="e.g. A design meetup on 14 May at 6pm in Leeds. 80 people, free, with two talks and drinks after. Or paste a link." />
      </Field>
      <div className="-mt-1 flex flex-wrap items-center gap-2">
        <AttachButton disabled={busy} onFiles={(incoming) => setFiles((prev) => acceptFiles(prev, incoming))} />
        {files.length ? null : <span className="text-sm text-text-secondary">Attach a poster or PDF</span>}
        <FileChips className="p-0" files={files} onRemove={(index) => setFiles((prev) => prev.filter((_, i) => i !== index))} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}Start Building</Button>
      </DialogFooter>
    </form>
  );
}
