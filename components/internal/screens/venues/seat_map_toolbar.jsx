"use client";

import React from "react";
import { ArrowLeft, LayoutGrid, Loader2, MousePointer2, Plus, Redo2, RefreshCw, Undo2, Upload } from "lucide-react";

import { Button, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@geiger/ui";
import { MAX_PLACES } from "@/lib/seating/places";
import { cn } from "@/lib/utils";

import { AddPlaceMenu } from "./seat_map_places";

const QUIET = "text-muted-foreground hover:bg-surface-active hover:text-foreground";

function StepButton({ word, keys, step, Icon, onClick }) {
  const label = step ? `${word}: ${step}` : word;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-sm" variant="ghost" disabled={!step} onClick={onClick} aria-label={label} className={QUIET}>
          <Icon className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} ({keys})
      </TooltipContent>
    </Tooltip>
  );
}

export function SeatMapToolbar({ steps, edits, selecting, onSelecting, hasSections, placeCount, rebuilding, onBack, onBowl, onImport, onRebuild, onAddPlace, onAdd }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        All Configurations
      </button>
      <TooltipProvider delayDuration={300}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <StepButton word="Undo" keys="Ctrl+Z" step={steps.undo} Icon={Undo2} onClick={edits.undo} />
            <StepButton word="Redo" keys="Ctrl+Shift+Z" step={steps.redo} Icon={Redo2} onClick={edits.redo} />
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={selecting}
            onClick={() => onSelecting(!selecting)}
            title="Click or drag a box to choose several sections or seats. Holding Shift does the same."
            className={cn(QUIET, selecting && "bg-surface-active text-foreground ring-1 ring-inset ring-border-strong")}
          >
            <MousePointer2 className="h-4 w-4" /> Select
          </Button>
          <Button size="sm" variant="ghost" className={QUIET} onClick={onBowl}>
            <LayoutGrid className="h-4 w-4" /> Generate Bowl
          </Button>
          <Button size="sm" variant="ghost" className={QUIET} onClick={onImport}>
            <Upload className="h-4 w-4" /> Import CSV
          </Button>
          {hasSections ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={rebuilding}
              onClick={onRebuild}
              title="Lay every section's seats out again from its place and layout. This can't be undone."
              className={QUIET}
            >
              {rebuilding ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Rebuild Seats
            </Button>
          ) : null}
          <AddPlaceMenu onAdd={onAddPlace} full={placeCount >= MAX_PLACES} />
          <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={onAdd}>
            <Plus className="h-4 w-4" /> Add Section
          </Button>
        </div>
      </TooltipProvider>
    </div>
  );
}
