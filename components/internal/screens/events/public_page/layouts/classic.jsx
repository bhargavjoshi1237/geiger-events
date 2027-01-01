"use client";

import { cn } from "@/lib/utils";

import { BannerHero } from "../hero";
import { Anchored, Shell, splitGrid } from "./shared";

export function ClassicLayout({ ctx }) {
  const {
    event,
    contentWidth,
    sectionGapStyle,
    themed,
    hero,
    sidebarLeft,
    brandBar,
    heroRegion,
    blocks,
    sidebarNodes,
    disclaimerSlot,
    meta,
    coverClass,
    coverStyle,
    bannerOverlay,
  } = ctx;
  const split = splitGrid(
    ctx,
    sidebarLeft,
    sidebarLeft ? "lg:grid-cols-[380px_1fr]" : "lg:grid-cols-[1fr_380px]",
  );

  return (
    <Shell width={contentWidth} className="relative z-10 py-16">
      {disclaimerSlot("top", "mb-8")}
      {brandBar}
      {hero === "banner" ? (
        <BannerHero
          event={event}
          tags={meta.tags}
          tagline={themed ? ctx.theme.tagline : ""}
          coverClass={coverClass}
          coverStyle={coverStyle}
          bannerOverlay={bannerOverlay}
        />
      ) : null}

      <div
        className={cn("grid grid-cols-1 gap-10 lg:gap-16", split.className)}
        style={split.style}
      >
        <div
          className={cn("min-w-0", themed ? "flex flex-col" : "space-y-10")}
          style={sectionGapStyle}
        >
          {heroRegion}
          {disclaimerSlot("hero")}
          {blocks.map((b) => (
            <Anchored key={b.id} ctx={ctx} block={b} />
          ))}
          {disclaimerSlot("content")}
        </div>

        <div
          className={cn(
            "space-y-4 lg:sticky lg:top-20 lg:self-start",
            sidebarLeft && "lg:order-first",
          )}
        >
          {sidebarNodes.map((b) => b.node)}
        </div>
      </div>
    </Shell>
  );
}
