"use client";

import React, { useState } from "react";
import { Loader2, Pencil } from "lucide-react";

import { detailRow } from "@/lib/ai_builder/details";
import { cn } from "@/lib/utils";
import { NAV_GROUPS } from "../event_sections";
import { CARD, QuietButton, Swatch } from "./parts";

const SHOWN = 6;
// The same icon the section has in the editor.
const iconOf = (section) => NAV_GROUPS.flatMap((group) => group.items).find((item) => item.key === section)?.icon ?? Pencil;

function Row({ row: { label, value, colour, wide }, undone }) {
  return (
    <li className={cn("text-[13px] leading-5", !wide && "flex items-start justify-between gap-4")}>
      {label ? <span className={cn("break-words text-text-secondary", wide ? "block" : "min-w-0")}>{label}</span> : null}
      <span className={cn("min-w-0 break-words", wide ? "block" : "flex items-center gap-2", label && !wide && "text-right", undone ? "text-text-tertiary line-through" : "text-foreground")}>
        <Swatch colour={colour} className="size-4 rounded" />{value}
      </span>
    </li>
  );
}

// One saved change. Its name shows it on the page; Undo takes back only this one.
export function ChangeCard({ change, onShow, onEdit, onUndo }) {
  const [all, setAll] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const { title, section, undone } = change;
  const rows = (change.details || []).map((text) => detailRow(text, section));
  const shown = all ? rows : rows.slice(0, SHOWN);
  const undo = async () => {
    setUndoing(true);
    await onUndo(change.id);
    setUndoing(false);
  };
  return (
    <section aria-label={title} className={CARD}>
      <div className={cn("flex h-11 items-center gap-2.5 pl-3 pr-1.5", rows.length && "border-b border-border")}>
        <span className="flex shrink-0 text-muted-foreground">{React.createElement(iconOf(section), { className: "size-4", "aria-hidden": true })}</span>
        <button type="button" disabled={undone} onClick={() => onShow(change)} title={undone ? undefined : "Show on the page"}
          className={cn("min-w-0 truncate rounded-sm text-left text-[13px] font-medium leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring", undone ? "text-text-tertiary" : "text-foreground underline-offset-2 hover:underline")}>
          {title}
        </button>
        <span className="flex-1" />
        {undone ? <span className="shrink-0 pr-2 text-xs text-text-secondary">Undone</span> : (
          <span className="flex shrink-0">
            <QuietButton aria-label={`Undo ${title}`} disabled={!onUndo || undoing} onClick={undo}>{undoing ? <Loader2 className="animate-spin" /> : null}Undo</QuietButton>
            <QuietButton aria-label={`Edit ${title}`} onClick={() => onEdit(section)}>Edit</QuietButton>
          </span>
        )}
      </div>
      {rows.length ? (
        <ul className="flex flex-col gap-2 p-3">
          {shown.map((row, i) => <Row key={`${row.label}-${i}`} row={row} undone={undone} />)}
          {rows.length > shown.length ? <li><QuietButton className="-ml-2 -mb-1" onClick={() => setAll(true)}>Show {rows.length - shown.length} More</QuietButton></li> : null}
        </ul>
      ) : null}
    </section>
  );
}
