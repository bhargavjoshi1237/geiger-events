"use client";

import React, { useEffect, useRef } from "react";

import { Slider } from "@geiger/ui/slider";
import { cn } from "@/lib/utils";

const NAMES = { low: "Low", medium: "Med", high: "High", xhigh: "XHigh" };
const SPOKEN = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high" };

// The middle of the slider's handle at each level: it stops half its own width before the ends.
const stop = (i, count) => `calc(8px + (100% - 16px) * ${i / (count - 1)})`;

// How hard the assistant thinks. It snaps to the levels the model has.
export function ThinkingSlider({ ref, levels, value, onChange }) {
  const own = useRef(null);
  const at = Math.max(0, levels.indexOf(value));
  const last = levels.length - 1;

  // The shared slider has no way to name its handle, so a screen reader would only hear a number.
  useEffect(() => {
    const handle = own.current?.querySelector("[role=slider]");
    handle?.setAttribute("aria-label", "Thinking level");
    handle?.setAttribute("aria-valuetext", SPOKEN[value]);
  }, [value]);

  return (
    <div ref={(node) => {
      own.current = node;
      if (ref) ref.current = node;
    }} className="px-2 pb-2 pt-1.5">
      <p className="text-sm text-foreground">Thinking</p>
      <p className="mt-0.5 text-xs text-text-secondary">Higher takes longer and uses more credits</p>
      <div className="relative mt-2.5">
        <Slider min={0} max={last} step={1} value={[at]} onValueChange={([next]) => onChange(levels[next])}
          className="h-5 cursor-pointer motion-safe:[&>span[style]]:transition-[left] motion-safe:[&>span[style]]:duration-150 motion-safe:[&_[data-slot=slider-range]]:transition-[right] motion-safe:[&_[data-slot=slider-range]]:duration-150" />
        {levels.map((level, i) => (i === at ? null : <span key={level} aria-hidden style={{ left: stop(i, levels.length) }} className={cn("pointer-events-none absolute top-1/2 size-1 -translate-1/2 rounded-full", i < at ? "bg-primary-foreground/60" : "bg-text-tertiary")} />))}
      </div>
      <div aria-hidden className="relative mt-1 h-4 text-xs">
        {levels.map((level, i) => (
          <button key={level} type="button" tabIndex={-1} onClick={() => onChange(level)} style={{ left: i === 0 ? 0 : i === last ? "100%" : stop(i, levels.length) }}
            className={cn("absolute top-0 transition-colors hover:text-foreground", i === last ? "-translate-x-full" : i > 0 && "-translate-x-1/2", i === at ? "font-medium text-foreground" : "text-text-secondary")}>
            {NAMES[level]}
          </button>
        ))}
      </div>
    </div>
  );
}
