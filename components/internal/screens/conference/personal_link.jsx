"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Link2Off, Loader2, Mail, RefreshCw } from "lucide-react";

import { Button, LogoLoading } from "@geiger/ui";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { callJson } from "@/lib/messaging/post_json";
import { getLink } from "@/lib/supabase/conference_links";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function linkSentence(link, now = new Date()) {
  if (!link?.id) return "No link yet. The first email or copy makes one.";
  if (link.revoked_at) return "Switched off. Sending or copying makes a new link.";
  if (link.expires_at && new Date(link.expires_at) <= now) return "Expired. Sending or copying makes a new link.";
  return [link.sent_at ? `Emailed ${day(link.sent_at)}` : "Not emailed yet", link.opened_at ? `opened ${day(link.opened_at)}` : "not opened yet", link.expires_at ? `works until ${day(link.expires_at)}` : ""].filter(Boolean).join(", ") + ".";
}

export async function linkAction(kind, id, action) {
  const res = await callJson("/api/conference/links", { body: { kind, id, action } });
  if (res.error) {
    toast.error(res.error);
    return false;
  }
  if (res.url) {
    try {
      await navigator.clipboard.writeText(res.url);
      toast.success(action === "replace" ? "New link copied. The old one no longer works." : "Link copied.");
    } catch {
      toast.message("Copy this link", { description: res.url, duration: 20000 });
    }
  } else toast.success(res.revoked ? "Link switched off." : "Email sent.");
  return true;
}

// The link to someone's own page: email it, copy it, replace it or switch it off.
export function PersonalLinkPanel({ kind, record, email, remind = false, children }) {
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let alive = true;
    getLink(kind, record.id).then((row) => alive && setLink(row || { failed: true }));
    return () => {
      alive = false;
    };
  }, [kind, record.id, version]);

  const run = (action) => async () => {
    if (action === "replace" && !(await confirm({ title: "Replace this link?", description: "The link they have now stops working.", action: "Replace" }))) return;
    if (action === "revoke" && !(await confirm({ title: "Switch this link off?", description: "Their page won't open any more. What they saved stays.", action: "Switch Off" }))) return;
    setBusy(action);
    await linkAction(kind, record.id, action);
    setBusy("");
    setVersion((v) => v + 1);
  };
  const icon = (action, Icon) => (busy === action ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />);

  if (!link) return <div className="py-6"><LogoLoading size={36} label="Loading the link" /></div>;
  const live = link.id && !link.revoked_at;
  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">{link.failed ? "Couldn't load the link's state. You can still send or copy it." : linkSentence(link)}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={Boolean(busy) || !email} onClick={run("send")}>{icon("send", Mail)} {link.sent_at && live ? "Email It Again" : "Email The Link"}</Button>
        {remind && link.sent_at && live ? <Button variant="outline" className={outline} disabled={Boolean(busy)} onClick={run("remind")}>{icon("remind", Mail)} Remind Them What&apos;s Missing</Button> : null}
        <Button variant="outline" className={outline} disabled={Boolean(busy)} onClick={run("copy")}>{icon("copy", Copy)} Copy Link</Button>
        {live ? (
          <>
            <Button variant="outline" className={outline} disabled={Boolean(busy)} onClick={run("replace")}>{icon("replace", RefreshCw)} New Link</Button>
            <Button variant="outline" className={outline} disabled={Boolean(busy)} onClick={run("revoke")}>{icon("revoke", Link2Off)} Switch Off</Button>
          </>
        ) : null}
      </div>
      {!email ? <p className="text-xs text-text-tertiary">Add an email address and save to send it by email.</p> : null}
      {children}
      {dialog}
    </div>
  );
}
