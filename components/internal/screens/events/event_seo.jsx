"use client";

import React, { useRef, useState } from "react";
import { Facebook, ImageIcon, Link2, Linkedin, Loader2, Twitter, Upload } from "lucide-react";
import { toast } from "sonner";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { eventMetadata, isIndexable } from "@/lib/events/page_meta";
import { publicEventUrl } from "@/lib/events/public_url";
import { useEventConfig } from "@/lib/events/use-event-config";
import { uploadEventImage } from "@/lib/supabase/storage";

const NETWORKS = [
  { title: "X", icon: Twitter, href: (url, text) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  { title: "Facebook", icon: Facebook, href: (url) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` },
  { title: "LinkedIn", icon: Linkedin, href: (url) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}` },
];

function searchNote(event) {
  if (event?.status === "Draft") return "Search engines can find this page once the event is published.";
  if (isIndexable(event)) return "Search engines may list this page.";
  if (event?.access?.indexing === false) return "Search engines are asked not to list this page. You can change that under Visibility.";
  return "Search engines are asked not to list this page, because the event isn't public. You can change that under Visibility.";
}

export function SeoSharingSection({ event }) {
  const [seo, setSeo, saveSeo, saving] = useEventConfig(event, "seo", {});
  const [uploading, setUploading] = useState(false);
  const picker = useRef(null);
  const set = (patch) => setSeo({ ...seo, ...patch });
  const url = publicEventUrl(event?.id || "");
  // The same details the page itself sends out, so the preview can't differ from it.
  const shown = eventMetadata({ ...event, locked: undefined, seo });
  const plain = eventMetadata({ ...event, locked: undefined, seo: {} });
  const image = shown.openGraph?.images?.[0]?.url || "";

  const upload = async (file) => {
    if (!file) return;
    setUploading(true);
    const stored = await uploadEventImage(event?.id, file);
    setUploading(false);
    if (!stored?.url) return toast.error("Couldn't upload that image.");
    set({ image: stored.url });
  };
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy the link."));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard title="Title, text and image" description="What search engines and link previews show. Leave a field empty to use the event's own.">
          <div className="grid gap-4">
            <Field label="Title" hint={`${(seo.title || "").length} of 70 characters. About 60 show in full.`}>
              <Input value={seo.title || ""} onChange={(e) => set({ title: e.target.value })} maxLength={70} placeholder={plain.title} />
            </Field>
            <Field label="Description" hint={`${(seo.description || "").length} of 200 characters. About 160 show in full.`}>
              <Textarea value={seo.description || ""} onChange={(e) => set({ description: e.target.value })} className="min-h-[120px]" maxLength={200} placeholder={plain.description || "Add a summary to the event, or write something here."} />
            </Field>
            <Field label="Image" hint="Shown when the link is shared. 1200 × 630 pixels fits best. The cover image is used when this is empty.">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => picker.current?.click()}>
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {seo.image ? "Replace Image" : "Upload Image"}
                </Button>
                {seo.image ? <Button type="button" variant="ghost" size="sm" onClick={() => set({ image: "" })}>Use the Cover Instead</Button> : null}
                <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
            </Field>
            <div className="flex justify-end">
              <Button disabled={saving || uploading} onClick={() => saveSeo(seo, { successMsg: "Saved." })}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save</Button>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Preview" description={searchNote(event)}>
          <div className="overflow-hidden rounded-xl border border-border bg-background">
            <div className="flex aspect-[1.91/1] items-center justify-center bg-surface-card bg-cover bg-center text-text-tertiary" style={image ? { backgroundImage: `url("${image}")` } : undefined}>
              {image ? null : <ImageIcon className="h-7 w-7" aria-hidden />}
            </div>
            <div className="space-y-1 p-4">
              <p className="truncate text-xs text-text-tertiary">{url.replace(/^https?:\/\//, "")}</p>
              <p className="line-clamp-2 text-sm font-semibold text-foreground">{shown.title}</p>
              <p className="line-clamp-2 text-xs text-text-secondary">{shown.description}</p>
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard title="Share the page">
        <div className="flex flex-wrap gap-2">
          {NETWORKS.map(({ title, icon: Icon, href }) => (
            <Button key={title} variant="outline" size="sm" asChild>
              <a href={href(url, shown.title)} target="_blank" rel="noopener noreferrer"><Icon className="h-4 w-4" /> {title}</a>
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={copy}><Link2 className="h-4 w-4" /> Copy Link</Button>
        </div>
      </SectionCard>
    </div>
  );
}
