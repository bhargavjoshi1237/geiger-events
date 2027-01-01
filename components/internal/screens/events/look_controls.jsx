"use client";

import { useState } from "react";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Field, SettingRow } from "@/components/internal/shared/screen_kit";
import {
  BAR_LAYOUTS, COVER_FOCUS, COVER_SHAPES, FILLED_COVERS, FOLDING_SECTIONS, LEAST_DARK, LINES, MARK_STYLES, MAX_MARK, PARTS, SECTION_FILLS, SECTION_SPACES, TEXT_STYLE,
  coverCanGo, partNames, resolveCover, resolveMark, resolveParts, resolveSections, sectionLines, styleFits, titleOnCover, withParts, withSection,
} from "@/lib/events/page_look";
import { phoneKey } from "@/lib/events/phone_design";
import { ColorField, OptionSelect } from "./theme_controls";

// The finer look of a page by hand: the same settings the assistant changes, with "Automatic" for what the design does by itself.

const AUTO = "auto";
const CUSTOM = "custom";
const HEX = /^#[0-9a-f]{6}$/i;
const withAuto = (options) => [{ key: AUTO, label: "Automatic" }, ...options];
const own = (value) => (value === AUTO ? undefined : value);

// A list of named colors with room for any other. A color only counts once it is written in full.
export function ColorPick({ label, value, options, start = "#888888", onChange }) {
  const [typed, setTyped] = useState(null);
  const custom = HEX.test(value || "");
  return (
    <div className="space-y-2">
      <Field label={label}>
        <OptionSelect value={custom ? CUSTOM : (value ?? AUTO)} options={[...withAuto(options), { key: CUSTOM, label: "Other Color" }]} onChange={(key) => onChange(key === CUSTOM ? start : own(key))} />
      </Field>
      {custom ? (
        <ColorField label={`${label}, other`} value={typed ?? value} onChange={(next) => {
          const whole = HEX.test(next);
          setTyped(whole ? null : next);
          if (whole) onChange(next.toLowerCase());
        }} />
      ) : null}
    </div>
  );
}

const STYLE_LABELS = { weight: "Weight", case: "Letters", spacing: "Letter spacing", align: "Side", font: "Font" };

// How one text is written. `skip` names what another setting on the same screen already covers.
export function TextStyle({ name, style = {}, skip = [], onChange }) {
  const fits = (key) => !skip.includes(key) && styleFits(name, key, key === "italic" ? true : TEXT_STYLE[key].options[0].key);
  const set = (key, value) => onChange({ [key]: value ?? null });
  return (
    <div className="grid gap-4 rounded-lg border border-border bg-surface-card p-3 sm:grid-cols-2">
      {fits("color") ? <ColorPick label="Color" value={style.color} options={TEXT_STYLE.color.options} onChange={(value) => set("color", value)} /> : null}
      {Object.entries(STYLE_LABELS).filter(([key]) => fits(key)).map(([key, label]) => (
        <Field key={key} label={label}>
          <OptionSelect value={style[key] ?? AUTO} options={withAuto(TEXT_STYLE[key].options)} onChange={(value) => set(key, own(value))} />
        </Field>
      ))}
      <SettingRow className="py-0 sm:col-span-2" title="Italic" checked={style.italic === true} onCheckedChange={(on) => set("italic", on || undefined)} />
    </div>
  );
}

// Part of the event's name in another color or slant.
export function TitleMark({ name = "", value, onChange }) {
  const mark = resolveMark(value);
  const [text, setText] = useState(value?.text || "");
  const missing = mark && !name.toLowerCase().includes(mark.text.toLowerCase());
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Words of the title that stand out" hint={missing ? "These words aren't in the event's name, so nothing stands out yet." : "Part of the event's name, as it is written there."}>
        <Input value={text} maxLength={MAX_MARK} placeholder={name.split(" ").at(-1)} onChange={(e) => {
          setText(e.target.value);
          onChange(resolveMark({ ...value, text: e.target.value }));
        }} />
      </Field>
      {mark ? (
        <Field label="How they stand out">
          <OptionSelect value={mark.style} options={MARK_STYLES} onChange={(style) => onChange({ ...mark, style })} />
        </Field>
      ) : null}
    </div>
  );
}

// Small parts of the page that can be left out. `usual` is what the computer page does, for a phone.
export function PageParts({ page, parts, usual = {}, place, onChange }) {
  const now = resolveParts(parts);
  const byItself = { ...usual, ...(page === "computer" ? { buy_bar: BAR_LAYOUTS.has(place.layout || "classic") } : {}) };
  const names = partNames(page).filter((name) => name !== "cover" || coverCanGo(place));
  return (
    <div className="grid gap-x-10 sm:grid-cols-2">
      {names.map((name) => (
        <SettingRow key={name} className="py-2" title={PARTS[name].label} checked={now[name] ?? byItself[name] ?? true} onCheckedChange={(shown) => onChange(withParts(now, { [name]: shown }, usual))} />
      ))}
    </div>
  );
}

const DARKNESS = [{ key: 0, label: "None" }, { key: 30, label: "A Little" }, { key: 50, label: "Half" }, { key: 70, label: "A Lot" }];
// The assistant can choose any number, so one that isn't on the list is added to it.
const including = (options, value) => (value === undefined || options.some((option) => option.key === value) ? options : [...options, { key: value, label: `${value}%` }]);

export function CoverLook({ value, place, onChange }) {
  const cover = resolveCover(value);
  const set = (patch) => onChange(resolveCover({ ...cover, ...patch }));
  return (
    <>
      {FILLED_COVERS.has(place.layout) ? null : (
        <Field label="Cover shape">
          <OptionSelect value={cover.shape ?? AUTO} options={withAuto(COVER_SHAPES)} onChange={(shape) => set({ shape: own(shape) })} />
        </Field>
      )}
      <Field label="Part of the cover to keep" hint="When the picture is cut to fit.">
        <OptionSelect value={cover.focus ?? AUTO} options={withAuto(including(COVER_FOCUS, cover.focus))} onChange={(focus) => set({ focus: own(focus) })} />
      </Field>
      <Field label="Darken the cover" hint="Takes the place of the overlay.">
        <OptionSelect value={cover.darkness ?? AUTO} options={withAuto(including(titleOnCover(place) ? DARKNESS.filter((option) => option.key >= LEAST_DARK) : DARKNESS, cover.darkness))} onChange={(darkness) => set({ darkness: own(darkness) })} />
      </Field>
    </>
  );
}

const SPACES = SECTION_SPACES.map((space) => (space.key === "normal" ? { ...space, key: AUTO, label: "Automatic" } : space));

// Background and room of one section, on either page.
export function SectionFrameFields({ value, start, onChange }) {
  return (
    <>
      <ColorPick label="Background" value={value.background} options={SECTION_FILLS} start={start} onChange={(background) => onChange({ background })} />
      <Field label="Space above">
        <OptionSelect value={value.above ?? AUTO} options={SPACES} onChange={(above) => onChange({ above: own(above) })} />
      </Field>
      <Field label="Space below">
        <OptionSelect value={value.below ?? AUTO} options={SPACES} onChange={(below) => onChange({ below: own(below) })} />
      </Field>
    </>
  );
}

// One section at a time, with the ones that already have a look of their own listed above the choice.
export function SectionLooks({ blocks, sections, start, nameOf, onChange }) {
  const [picked, setPicked] = useState(null);
  const now = resolveSections(sections);
  const choices = blocks.map((block) => ({ key: phoneKey(block), label: nameOf(block) }));
  const labelOf = (key) => choices.find((choice) => choice.key === key)?.label ?? key;
  const changed = Object.keys(now).filter((key) => choices.some((choice) => choice.key === key));
  const value = now[picked] ?? {};
  const set = (patch) => onChange(withSection(now, picked, patch));
  return (
    <div className="space-y-4">
      {changed.length ? (
        <ul className="divide-y divide-border">
          {changed.map((key) => (
            <li key={key} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 text-sm text-text-secondary">{sectionLines({ [key]: now[key] }, labelOf).join(" · ")}</span>
              <Button size="sm" variant="ghost" className="text-xs" aria-label={`Reset ${labelOf(key)}`} onClick={() => onChange(resolveSections({ ...now, [key]: undefined }))}>Reset</Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Section">
          <OptionSelect value={picked} options={choices} placeholder="Choose a section" onChange={setPicked} />
        </Field>
        {picked ? <SectionFrameFields key={picked} value={value} start={start} onChange={set} /> : null}
        {picked === "about" ? (
          <Field label="Lines before Show More" hint="Empty shows all of it.">
            <Input key={value.lines ?? "all"} type="number" min={LINES.min} max={LINES.max} defaultValue={value.lines ?? ""} onBlur={(e) => set({ lines: e.target.value === "" ? undefined : Math.min(LINES.max, Math.max(LINES.min, Math.round(Number(e.target.value)))) })} />
          </Field>
        ) : null}
        {FOLDING_SECTIONS.has(picked) ? <SettingRow className="py-0 sm:col-span-2" title="Start folded" description="Only the heading shows until someone opens it." checked={value.closed === true} onCheckedChange={(closed) => set({ closed: closed || undefined })} /> : null}
        {picked ? <SettingRow className="py-0 sm:col-span-2" title="Only on phones" description="Leaves it out on computers." checked={value.only === "phone"} onCheckedChange={(only) => set({ only: only ? "phone" : undefined })} /> : null}
      </div>
    </div>
  );
}
