"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { spaceOf } from "@/lib/events/page_look";
import { bandTokens } from "@/lib/events/theme";
import { cn } from "@/lib/utils";

// The colours a section's own background brings with it, so its text stays readable.
export function fillTokens(kind, { accent, brand, bg }) {
  if (!kind || kind === "plain" || kind === "shaded") return null;
  const tokens = bandTokens(kind === "brand" ? accent || brand : kind, "", bg);
  return tokens ? { ...tokens, "--surface-active": tokens["--surface-card"], "--surface-subtle": tokens["--surface-card"] } : null;
}

// More room is added inside, where it can't fold into the gap between two sections; less room pulls the section in.
const room = (key) => {
  const by = spaceOf(key);
  return { padding: by > 0 ? by : undefined, margin: by < 0 ? by : undefined };
};

// A section on a computer with a background, room or folding of its own. Sections without any of these aren't wrapped.
export function SectionFrame({ settings, title, colors, children }) {
  const { background, closed, above, below } = settings;
  const [open, setOpen] = useState(!closed);
  const tokens = fillTokens(background, colors);
  const filled = background === "shaded" || Boolean(tokens);
  const [top, bottom] = [room(above), room(below)];

  return (
    <div
      className="min-w-0 has-[>[data-section-fill]:empty]:hidden"
      style={{ paddingTop: top.padding, marginTop: top.margin, paddingBottom: bottom.padding, marginBottom: bottom.margin }}
    >
    <div
      data-section-fill
      className={cn("min-w-0", filled && "rounded-2xl p-6 sm:p-8", background === "shaded" && "bg-surface-subtle [&>*]:[--surface-subtle:var(--surface-active)]")}
      style={tokens || undefined}
    >
      {closed ? (
        <>
          <h2 className="text-xl font-semibold text-foreground">
            <button type="button" aria-expanded={open} onClick={() => setOpen((now) => !now)} className="flex w-full items-center justify-between gap-3 text-left [text-transform:inherit]" style={{ font: "inherit", letterSpacing: "inherit" }}>
              {title}
              <ChevronDown aria-hidden className={cn("h-5 w-5 shrink-0 text-text-secondary transition-transform", open && "rotate-180")} />
            </button>
          </h2>
          {/* A map that starts hidden measures itself as nothing, so what is folded isn't drawn until it's opened. */}
          {open ? <div className="pt-4 [&_[data-section-title]]:hidden">{children}</div> : null}
        </>
      ) : (
        children
      )}
    </div>
    </div>
  );
}
