"use client";

import React from "react";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";

import { ActionMenu } from "@geiger/ui/action-menu";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import { cn } from "@/lib/utils";

// One sellable extra (offering, slot, purchasable, bundle): what it is on the left, then price, on/off and actions in one line on the right.
// `meta` is a list of { icon, label }; falsy entries are skipped. `onMove(dir)` adds the reorder actions.
export function ItemCard({
  icon: Icon,
  title,
  description,
  meta = [],
  price,
  noun = "item",
  enabled = true,
  onToggle,
  onEdit,
  onMove,
  isFirst,
  isLast,
  onDelete,
  children,
}) {
  const facts = meta.filter(Boolean);
  return (
    <div className="rounded-xl border border-border bg-surface-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:flex-nowrap">
        <div className={cn("flex min-w-0 flex-1 basis-60 items-center gap-4 transition-opacity", enabled ? "" : "opacity-50")}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            {description ? (
              <p title={description} className="mt-0.5 truncate text-xs text-text-secondary sm:max-w-[95%]">
                {description}
              </p>
            ) : null}
            {facts.length ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-tertiary">
                {facts.map(({ icon: FactIcon, label }) => (
                  <span key={label} className="inline-flex items-center gap-1.5 tabular-nums">
                    {FactIcon ? <FactIcon className="h-3 w-3 shrink-0" /> : null}
                    {label}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-3">
          {price ? (
            <span className={cn("text-sm font-semibold tabular-nums text-foreground", enabled ? "" : "opacity-50")}>{price}</span>
          ) : null}
          <Switch checked={enabled} onCheckedChange={onToggle} aria-label={`${enabled ? "Disable" : "Enable"} ${noun}`} />
          <div className="flex items-center gap-1 border-l border-border pl-3 sm:flex-col sm:gap-0">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onEdit}
              title="Edit"
              aria-label={`Edit ${noun}`}
              className="text-text-secondary hover:bg-surface-active hover:text-foreground"
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <ActionMenu
              label={`More actions for ${title}`}
              items={[
                onMove && { icon: ArrowUp, label: "Move up", disabled: isFirst, onSelect: () => onMove(-1) },
                onMove && { icon: ArrowDown, label: "Move down", disabled: isLast, onSelect: () => onMove(1) },
                { separator: true },
                { icon: Trash2, label: "Delete", destructive: true, onSelect: onDelete },
              ]}
            />
          </div>
        </div>
      </div>
      {children ? <div className={cn("mt-3 border-t border-border pt-3", enabled ? "" : "opacity-50")}>{children}</div> : null}
    </div>
  );
}
