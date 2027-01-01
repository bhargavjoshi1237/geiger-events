"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";
import { sectionTitle } from "@/lib/events/section_titles";
import { resolveHighlightsDisplay } from "@/lib/events/section_display";
import { useReveal } from "./use_in_view";
import { ShowAllToggle } from "./show_all_toggle";

const pad = (n) => String(n).padStart(2, "0");

// Stagger index for the reveal: rows opened by "Show all" start their own cascade instead of waiting behind the first ones.
const stagger = (i, visible) => (visible && i >= visible ? i - visible : i);

// Numbered rows: an outlined numeral, the title, then its detail, ruled like a fight card.
function Ledger({ items, visible }) {
  return (
    <ol className="border-b border-border">
      {items.map((h, i) => (
        <li
          key={h.id || i}
          style={{ "--i": stagger(i, visible) }}
          className="ev-hl-item group relative grid gap-x-8 gap-y-2 border-t border-border py-6 sm:grid-cols-[4.5rem_minmax(0,0.85fr)_minmax(0,1.15fr)] sm:items-baseline sm:py-7"
        >
          <span aria-hidden className="ev-hl-num text-[2.5rem] sm:text-[3.25rem]">
            {pad(i + 1)}
          </span>
          <h3 data-text="expect" className="ev-hl-title text-xl font-bold leading-tight text-foreground sm:text-2xl">
            {h.title}
          </h3>
          {h.detail ? (
            <p data-text="expect-details" className="text-sm leading-relaxed text-muted-foreground sm:text-[0.95rem]">
              {h.detail}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

// Columns of big numbers, each topped by a rule that draws in.
function NumberedGrid({ items, visible }) {
  return (
    <ol className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((h, i) => (
        <li
          key={h.id || i}
          style={{ "--i": stagger(i, visible) }}
          className="ev-hl-item group relative border-t border-border pt-5"
        >
          <span aria-hidden className="ev-hl-num block text-[3.5rem] sm:text-[4.5rem]">
            {pad(i + 1)}
          </span>
          <h3 data-text="expect" className="ev-hl-title mt-3 text-lg font-bold leading-tight text-foreground sm:text-xl">
            {h.title}
          </h3>
          {h.detail ? (
            <p data-text="expect-details" className="mt-2 text-sm leading-relaxed text-muted-foreground">{h.detail}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function HighlightsBlock({ event, accent }) {
  const [ref, reveal] = useReveal();
  const [expanded, setExpanded] = useState(false);
  const items = (Array.isArray(event.highlights) ? event.highlights : []).filter((h) => h?.title);
  if (!items.length) return null;
  const { style, visible } = resolveHighlightsDisplay(event.highlightsDisplay);
  const List = style === "grid" ? NumberedGrid : Ledger;
  const collapses = visible > 0 && items.length > visible;
  const shown = collapses && !expanded ? items.slice(0, visible) : items;

  return (
    <section
      ref={ref}
      data-reveal={reveal}
      style={{ "--hl-accent": accent?.color || "var(--primary)" }}
      className={cn("ev-hl space-y-6", style === "grid" && "space-y-8")}
    >
      <h2 data-section-title className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
        {sectionTitle(event, "expect")}
      </h2>
      <List items={shown} visible={collapses ? visible : 0} />
      {collapses ? (
        <ShowAllToggle
          expanded={expanded}
          total={items.length}
          noun="highlights"
          onToggle={() => setExpanded((e) => !e)}
        />
      ) : null}
    </section>
  );
}
