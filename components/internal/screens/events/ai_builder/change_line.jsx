"use client";

import React, { useId, useState } from "react";
import { Loader2, Pencil, Smartphone, Undo2 } from "lucide-react";

import { detailRow } from "@/lib/ai_builder/details";
import { onPhone } from "@/lib/ai_builder/turns";
import { cn } from "@/lib/utils";
import { NAV_GROUPS } from "../event_sections";
import { IconButton, LINE, LINE_MORE, LineIcon, LineToggle, Swatch } from "./parts";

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

// One saved change. Its name shows it on the page, the count opens what changed, and Undo takes back only this one.
export function ChangeLine({ change, onShow, onEdit, onUndo }) {
  const [open, setOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const list = useId();
  const { title, section, undone } = change;
  const rows = (change.details || []).map((text) => detailRow(text, section));
  const count = `${rows.length} ${rows.length === 1 ? "change" : "changes"}`;
  const undo = async () => {
    setUndoing(true);
    await onUndo(change.id);
    setUndoing(false);
  };
  return (
    <section aria-label={title} data-line="">
      <div className={cn(LINE, "items-center")}>
        <LineIcon>{React.createElement(onPhone(change) ? Smartphone : iconOf(section), { className: "size-4", "aria-hidden": true })}</LineIcon>
        <button type="button" disabled={undone} onClick={() => onShow(change)} title={undone ? undefined : "Show on the page"}
          className={cn("min-w-0 truncate rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", undone ? "text-text-tertiary" : "text-foreground underline-offset-2 hover:underline")}>
          {title}
        </button>
        {rows.length ? <LineToggle open={open} aria-controls={list} aria-label={`${count} to ${title}`} onClick={() => setOpen(!open)} className="shrink-0 text-text-secondary">{count}</LineToggle> : null}
        {undone ? <span className="ml-auto shrink-0 text-xs text-text-secondary">Undone</span> : (
          <span className="-mr-1.5 ml-auto flex shrink-0 gap-0.5">
            <IconButton icon={undoing ? Loader2 : Undo2} iconClassName={undoing ? "animate-spin" : undefined} label={`Undo ${title}`} disabled={!onUndo || undoing} onClick={undo} />
            <IconButton icon={Pencil} label={`Edit ${title}`} onClick={() => onEdit(section)} />
          </span>
        )}
      </div>
      {open ? <ul id={list} className={LINE_MORE}>{rows.map((row, i) => <Row key={`${row.label}-${i}`} row={row} undone={undone} />)}</ul> : null}
    </section>
  );
}
