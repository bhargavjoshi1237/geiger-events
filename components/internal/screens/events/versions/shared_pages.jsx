"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink, Link2Off } from "lucide-react";

import { ActionMenu } from "@geiger/ui";
import { SectionCard } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { sharedEventUrl } from "@/lib/events/public_url";
import { titleOf } from "@/lib/events/versions/words";
import { listShares, sharePage, stopShare } from "@/lib/supabase/event_shares";

async function copyLink(token) {
  try {
    await navigator.clipboard.writeText(sharedEventUrl(token));
    toast.success("Link copied.");
  } catch {
    toast.error("Couldn't copy the link. Open the page and copy its address.");
  }
}

// Opens the page of a draft, or of one version, at a link anyone can look at. Gives back whether there is one.
export async function openSharedPage(eventId, { versionId = null, unsaved = false } = {}) {
  // Opened with the click itself: a browser blocks a tab that comes later.
  const tab = window.open("", "_blank");
  const found = await sharePage(eventId, versionId);
  if (!found?.token) {
    tab?.close();
    toast.error(found?.absent ? "Sharing a page before it's published isn't available yet." : found?.missing ? "This version was deleted." : "Couldn't open the page. Try again.");
    return false;
  }
  if (tab) {
    tab.opener = null;
    tab.location.replace(sharedEventUrl(found.token));
  }
  toast("Anyone with the link can see this page", {
    description: `Registration is off on it.${unsaved ? " Changes you haven't saved aren't there yet." : ""}${tab ? "" : " Your browser blocked the new tab, so copy the link instead."}`,
    action: { label: "Copy Link", onClick: () => copyLink(found.token) },
  });
  return true;
}

// Every link to this event that still works. `versions` is read again with each change, so a deleted one drops out.
export function SharedPagesCard({ event, versions }) {
  const [shares, setShares] = useState([]);
  const { confirm, dialog } = useConfirm();
  useEffect(() => {
    let alive = true;
    listShares(event.id).then((found) => alive && setShares(found));
    return () => {
      alive = false;
    };
  }, [event.id, versions]);

  const rows = shares.map((share) => ({ ...share, version: versions.find((version) => version.id === share.versionId) })).filter((share) => !share.versionId || share.version);
  const stop = async (share, name) => {
    const yes = await confirm({ title: `Stop sharing ${name}?`, description: "The link stops working for everyone who has it. Sharing it again makes a new link.", cancel: "Keep Sharing", action: "Stop Sharing", destructive: true });
    if (!yes) return;
    if (await stopShare(share.id)) {
      setShares((now) => now.filter((item) => item.id !== share.id));
      toast.success("The link doesn't work any more.");
    } else toast.error("Couldn't stop sharing it. Try again.");
  };

  return (
    <>
      {rows.length ? (
        <SectionCard title="Shared Links">
          <ul className="-my-3 divide-y divide-border">
            {rows.map((share) => {
              const name = share.version ? titleOf(share.version) : "the event as it is now";
              return (
                <li key={share.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1 break-words">
                    <p className="text-sm font-medium text-foreground">{share.version ? name : "The event as it is now"}</p>
                    <p className="text-sm text-text-secondary">{share.version || event.status === "Draft" ? "Anyone with the link can see it. Registration is off." : "The event is published, so the link opens its page."}</p>
                  </div>
                  <ActionMenu
                    label={`More for the link to ${name}`}
                    items={[
                      { icon: ExternalLink, label: "Open Page", onSelect: () => window.open(sharedEventUrl(share.token), "_blank", "noopener") },
                      { icon: Copy, label: "Copy Link", onSelect: () => copyLink(share.token) },
                      { separator: true },
                      { icon: Link2Off, label: "Stop Sharing", destructive: true, onSelect: () => stop(share, name) },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        </SectionCard>
      ) : null}
      {dialog}
    </>
  );
}
