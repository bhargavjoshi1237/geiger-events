"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { resolveStyles, withStyles } from "@/lib/events/page_look";
import { TEXTS, TEXT_SIZE, resolveSizes, textNames, withSizes } from "@/lib/events/text_sizes";
import { cn } from "@/lib/utils";
import { TextStyle } from "./look_controls";
import { OptionSelect, PercentSlider } from "./theme_controls";

// The phone screen has its own setting for the title's side.
const SKIPPED = { phone: { title: ["align"] } };

// The size and style of every kind of text on the page. Only the ones somebody changed are listed, and the menu adds another.
export function TextSizes({ page, sizes, styles, usual = {}, onChange }) {
  const [added, setAdded] = useState([]);
  const [open, setOpen] = useState(null);
  const own = resolveSizes(sizes, page);
  const written = resolveStyles(styles);
  const names = textNames(page);
  const listed = names.filter((name) => own[name] !== undefined || written[name] || added.includes(name));
  const rest = names.filter((name) => !listed.includes(name));

  // A size that passes its usual one on the way isn't kept, and its slider has to stay.
  const add = (name) => setAdded((now) => (now.includes(name) ? now : [...now, name]));
  const set = (name, size) => {
    add(name);
    onChange({ textSizes: withSizes(own, { [name]: size }, page, usual) });
  };
  const restyle = (name, patch) => {
    add(name);
    onChange({ textStyles: withStyles(written, { [name]: patch }) });
  };
  const reset = (name) => {
    setAdded((now) => now.filter((other) => other !== name));
    onChange({ textSizes: withSizes(own, { [name]: usual[name] ?? 100 }, page, usual), textStyles: withStyles(written, { [name]: null }) });
  };

  return (
    <div className="space-y-4">
      {listed.length ? (
        <ul className="space-y-1">
          {listed.map((name) => (
            <li key={name}>
              <div className="grid items-center gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)_auto]">
                <span className="text-sm text-foreground">{TEXTS[name]}</span>
                <PercentSlider label={`${TEXTS[name]} size`} value={own[name] ?? usual[name] ?? 100} range={TEXT_SIZE} onChange={(size) => set(name, size)} />
                <span className="flex justify-self-end">
                  <Button size="sm" variant="ghost" className="text-xs" aria-expanded={open === name} aria-label={`Style of ${TEXTS[name]}`} onClick={() => setOpen((now) => (now === name ? null : name))}>
                    Style <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open === name && "rotate-180")} />
                  </Button>
                  <Button size="sm" variant="ghost" className="text-xs" aria-label={`Reset ${TEXTS[name]}`} onClick={() => reset(name)}>Reset</Button>
                </span>
              </div>
              {open === name ? <div className="pb-3 pt-1"><TextStyle name={name} style={written[name]} skip={SKIPPED[page]?.[name]} onChange={(patch) => restyle(name, patch)} /></div> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {rest.length ? (
        <div className="max-w-xs">
          <OptionSelect value={null} options={rest.map((name) => ({ key: name, label: TEXTS[name] }))} placeholder="Choose a text to change" aria-label="Choose a text to change" onChange={add} />
        </div>
      ) : null}
    </div>
  );
}
