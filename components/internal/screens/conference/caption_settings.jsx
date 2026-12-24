"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { callJson } from "@/lib/messaging/post_json";

// The project's own AssemblyAI account. The key is checked and stored encrypted on the server; it never comes back to the browser.
export function CaptionConnection({ projectId, connection, onChange }) {
  const [key, setKey] = useState("");
  const [region, setRegion] = useState("us");
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  const send = async (body, said) => {
    setBusy(true);
    const res = await callJson("/api/conference/captions", { body: { projectId, ...body } });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setKey("");
    toast.success(said);
    return onChange();
  };
  const disconnect = async () => {
    if (await confirm({ title: "Disconnect AssemblyAI?", description: "Captions still being made will stop. Finished ones stay.", action: "Disconnect", destructive: true })) await send({ action: "disconnect" }, "Disconnected.");
  };
  if (connection) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">AssemblyAI is {connection.status === "error" ? "not working" : "connected"}</p>
          <p className="text-xs text-text-secondary">{connection.status === "error" ? connection.lastError : `Key ending in ${connection.info.keyEnd}, ${connection.info.region === "eu" ? "EU" : "US"} servers. AssemblyAI bills you directly.`}</p>
        </div>
        <Button variant="outline" size="sm" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground" disabled={busy} onClick={disconnect}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Disconnect</Button>
        {dialog}
      </div>
    );
  }
  return (
    <SectionCard title="AssemblyAI" description="Not connected. It turns speech into captions using your own account, and bills you directly. You can upload caption files without it.">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); send({ action: "connect", key, region }, "Connected."); }}>
        <div className="min-w-0 flex-1 basis-64">
          <Field label="API key" hint="From the API keys page of your AssemblyAI dashboard." htmlFor="assembly-key">
            <Input id="assembly-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
        </div>
        <div className="w-full sm:w-44">
          <Field label="Servers">
            <Select value={region} onValueChange={setRegion}>
              <SelectTrigger aria-label="Servers"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="us">United States</SelectItem><SelectItem value="eu">European Union</SelectItem></SelectContent>
            </Select>
          </Field>
        </div>
        <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={busy || !key.trim()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Connect</Button>
      </form>
    </SectionCard>
  );
}
