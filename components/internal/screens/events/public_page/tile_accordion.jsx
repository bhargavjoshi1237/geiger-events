"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";

const TILE_COLUMNS = {
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-4",
  5: "md:grid-cols-5",
  6: "md:grid-cols-6",
};

const TILE_SHAPES = {
  landscape: "aspect-[4/3]",
  square: "aspect-square",
  portrait: "aspect-[3/4]",
};

const pad = (n) => String(n).padStart(2, "0");

function Tile({ item, index, open, controls, onClick, shape, tileRef }) {
  return (
    <button
      ref={tileRef}
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-controls={controls}
      className={cn(
        "ev-tiles-tile group relative isolate flex w-full overflow-hidden rounded-xl border border-border bg-surface-subtle text-left",
        TILE_SHAPES[shape] || TILE_SHAPES.square,
      )}
    >
      {item.image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.image} alt="" loading="lazy" className="absolute inset-0 -z-10 h-full w-full object-cover" />
          <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/30 to-black/10" />
        </>
      ) : null}
      <span className="flex w-full flex-col justify-between p-3 sm:p-4">
        <span className="flex items-start justify-between gap-2">
          <span className={cn("text-xs font-semibold tabular-nums", item.image ? "text-white/70" : "text-text-tertiary")}>
            {pad(index + 1)}
          </span>
          <span
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-full border transition-transform duration-300",
              item.image ? "border-white/30 bg-black/30 text-white backdrop-blur" : "border-border text-text-secondary",
              open && "rotate-45",
            )}
          >
            <Plus className="h-3.5 w-3.5" />
          </span>
        </span>
        <span
          data-text="blocks"
          className={cn(
            "text-base font-semibold leading-tight sm:text-lg",
            item.image ? "text-white" : "text-foreground",
          )}
        >
          {item.q}
        </span>
      </span>
    </button>
  );
}

// Image tiles in a grid; opening one drops a single shared panel under the whole grid, a caret pointing at its tile.
export function TileAccordion({ title, items, columns, shape, firstOpen, accent, renderContent, Heading }) {
  const panelId = useId();
  const [active, setActive] = useState(firstOpen === "closed" ? null : 0);
  // Keeps the last opened content on screen while the panel collapses.
  const [shown, setShown] = useState(0);
  const [caretX, setCaretX] = useState(null);
  const gridRef = useRef(null);
  const tileRefs = useRef([]);

  const open = active !== null && active < items.length;
  const current = items[Math.min(open ? active : shown, items.length - 1)];

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !open) return undefined;
    const measure = () => {
      const tile = tileRefs.current[active];
      if (tile) setCaretX(tile.offsetLeft + tile.offsetWidth / 2);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [active, open]);

  const toggle = (i) => {
    if (active === i) {
      setActive(null);
      return;
    }
    setActive(i);
    setShown(i);
  };

  return (
    <section className="space-y-4" style={{ "--tile-accent": accent?.color || "var(--primary)" }}>
      {title ? <Heading>{title}</Heading> : null}
      <div className="ev-tiles" data-open={open}>
        <div ref={gridRef} className={cn("relative grid grid-cols-2 gap-3", TILE_COLUMNS[columns] || TILE_COLUMNS[4])}>
          {items.map((item, i) => (
            <Tile
              key={i}
              item={item}
              index={i}
              open={active === i}
              controls={panelId}
              shape={shape}
              onClick={() => toggle(i)}
              tileRef={(el) => {
                tileRefs.current[i] = el;
              }}
            />
          ))}
        </div>

        <div id={panelId} role="region" className="ev-tiles-panel" data-open={open}>
          <div className="min-h-0 overflow-hidden">
            <div className="relative pt-3">
              {caretX !== null ? (
                <span
                  aria-hidden
                  className="ev-tiles-caret absolute top-1 z-10 h-4 w-4 -translate-x-1/2 rotate-45 border-l border-t border-border bg-surface-subtle"
                  style={{ left: caretX }}
                />
              ) : null}
              <div className="rounded-2xl border border-border bg-surface-subtle p-5 sm:p-8">
                {current ? (
                  <div
                    key={open ? active : `closed-${shown}`}
                    className="ev-tiles-content grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-10"
                  >
                    <h3 className="text-2xl font-bold leading-tight text-foreground sm:text-3xl">{current.q}</h3>
                    <div className="min-w-0">{renderContent(current)}</div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
