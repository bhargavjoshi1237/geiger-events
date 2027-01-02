"use client";

import { useState } from "react";
import { Eye, ImageOff } from "lucide-react";

import { Button, LogoLoading } from "@geiger/ui";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@geiger/ui/dialog";
import { cn } from "@/lib/utils";

const PLACEHOLDER = "flex h-56 w-80 max-w-full flex-col items-center justify-center gap-3 text-center text-sm text-text-secondary";

function Photo({ url, name }) {
  const [status, setStatus] = useState("loading");
  if (status === "failed") {
    return (
      <div role="alert" className={PLACEHOLDER}>
        <ImageOff className="h-6 w-6 text-text-tertiary" />
        Couldn&apos;t load this photo. Close it and try again.
      </div>
    );
  }
  return (
    <>
      {status === "loading" ? (
        <div className={PLACEHOLDER}>
          <LogoLoading size={48} aria-label="Loading photo" />
        </div>
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={`View from ${name}`}
        onLoad={() => setStatus("ready")}
        onError={() => setStatus("failed")}
        className={cn("mx-auto max-h-[calc(100dvh-7rem)] max-w-full rounded-lg", status === "ready" ? "block" : "hidden")}
      />
    </>
  );
}

// "View from here" for a section with a photo, and nothing for one without. The dialog's body mounts when it opens, so the photo loads only then.
export function SectionView({ section, className }) {
  if (!section?.viewUrl) return null;
  const name = section.name || "Section";
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-label={`View from here, ${name}`}
          className={cn(
            "relative border border-border text-text-secondary hover:bg-surface-active hover:text-foreground pointer-coarse:h-8",
            className,
          )}
        >
          <Eye />
          View from here
        </Button>
      </DialogTrigger>
      {/* w-max, because a centred dialog left to size itself stops at half the screen. */}
      <DialogContent className="block w-max max-w-[calc(100vw-2rem)] p-4">
        <DialogTitle className="mb-3 truncate pr-8 text-base leading-6 normal-case">{name}</DialogTitle>
        <Photo url={section.viewUrl} name={name} />
      </DialogContent>
    </Dialog>
  );
}
