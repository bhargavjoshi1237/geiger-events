"use client";

import React from "react";
import { TriangleAlert } from "lucide-react";

import { ActionMenu, Button } from "@geiger/ui";

import { Swatch } from "./kind_dialog";

export function PanelHeading({ title, hint, action }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h4 className="text-sm font-semibold text-foreground">{title}</h4>
        <p className="mt-0.5 text-xs text-text-secondary">{hint}</p>
      </div>
      {action}
    </div>
  );
}

// One price level or hold: its name chooses its seats, its button applies it to the choice.
export function KindRow({ name, color, detail, note, warning, apply, applyLabel, canApply, onApply, onChoose, menu }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onChoose}
          disabled={!onChoose}
          aria-label={onChoose ? `Choose the seats in ${name}` : undefined}
          title={onChoose ? "Choose these seats" : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left text-sm font-medium text-foreground outline-none enabled:hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Swatch color={color} />
          <span className="truncate">{name}</span>
        </button>
        <Button
          size="sm"
          variant="outline"
          aria-label={applyLabel}
          disabled={!canApply}
          onClick={onApply}
          className="border-border bg-transparent text-foreground hover:bg-surface-active"
        >
          {apply}
        </Button>
        {menu ? <ActionMenu label={`Actions for ${name}`} items={menu} /> : <span className="w-8 shrink-0" />}
      </div>
      <p className="mt-1 pl-5 text-xs tabular-nums text-text-secondary">{detail}</p>
      {note ? <p className="pl-5 text-xs text-text-tertiary">{note}</p> : null}
      {warning ? (
        <p className="mt-1 flex items-start gap-1.5 pl-5 text-xs text-amber-700 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
          {warning}
        </p>
      ) : null}
    </li>
  );
}
