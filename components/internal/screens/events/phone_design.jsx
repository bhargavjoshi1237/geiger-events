"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, Image as ImageIcon, Info, Ticket } from "lucide-react";

import { Field, SectionCard, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { ALWAYS_SHOWN, COUNTS, FOLDS, HEADING_SIZE, PHONE_SETTINGS, TITLE_SIZE, phoneKey, phoneLines, phoneSection, resolvePhone, showsOnPhone, withPhone, withPhoneSection } from "@/lib/events/phone_design";
import { phoneSequence } from "@/lib/events/phone_layout";
import { resolveParts } from "@/lib/events/page_look";
import { resolveSizes } from "@/lib/events/text_sizes";
import { PAGE_LAYOUTS } from "@/lib/events/theme";
import { uploadEventImage } from "@/lib/supabase/storage";
import { cn } from "@/lib/utils";
import { ImageField } from "../checkin/badge/image_field";
import { getBlockMeta } from "./page_block_library";
import { PageParts, SectionFrameFields } from "./look_controls";
import { TextSizes } from "./text_sizes";
import { OptionSelect, PercentSlider } from "./theme_controls";

const AUTO = "auto";
const FIRST_OPTIONS = [{ key: AUTO, label: "Automatic" }, { key: 0, label: "All" }, ...[2, 3, 4, 5, 6, 8, 10, 15].map((n) => ({ key: n, label: `First ${n}` }))];
// The layouts whose opening follows the page's own hero style.
const HERO_LAYOUTS = ["classic", "anchored", "appshell"];
const EXTRA = { gallery: { label: "Photo gallery", icon: ImageIcon }, tickets: { label: "Tickets", icon: Ticket }, infographics: { label: "Infographics", icon: Info } };

// One setting, marked while the phone does something of its own.
function PhoneField({ label, hint, own, onReset, children }) {
  return (
    <div className="relative min-w-0">
      <Field label={label} hint={hint}>{children}</Field>
      {own ? (
        <span className="absolute -top-0.5 right-0 flex items-center gap-1 text-xs text-text-secondary">
          Phone only
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs text-foreground" aria-label={`Reset ${label}`} onClick={onReset}>Reset</Button>
        </span>
      ) : null}
    </div>
  );
}

function PhonePick({ name, phone, onSet, auto = "Automatic", hint }) {
  const { label, options } = PHONE_SETTINGS[name];
  return (
    <PhoneField label={label} hint={hint} own={phone[name] !== undefined} onReset={() => onSet({ [name]: undefined })}>
      <OptionSelect value={phone[name] ?? AUTO} options={[{ key: AUTO, label: auto }, ...options]} onChange={(value) => onSet({ [name]: value === AUTO ? undefined : value })} />
    </PhoneField>
  );
}

function PhonePercent({ name, phone, onSet, range, hint }) {
  const { label } = PHONE_SETTINGS[name];
  return (
    <PhoneField label={label} hint={hint} own={phone[name] !== undefined} onReset={() => onSet({ [name]: undefined })}>
      <PercentSlider label={label} value={phone[name] ?? 100} range={range} onChange={(value) => onSet({ [name]: value })} />
    </PhoneField>
  );
}

function PhoneText({ name, phone, onSet, placeholder, hint }) {
  const { label, max } = PHONE_SETTINGS[name];
  return (
    <PhoneField label={label} hint={hint} own={phone[name] !== undefined} onReset={() => onSet({ [name]: undefined })}>
      <Input value={phone[name] || ""} maxLength={max} placeholder={placeholder} onChange={(e) => onSet({ [name]: e.target.value })} />
    </PhoneField>
  );
}

const rowButton = "text-text-secondary hover:bg-surface-active hover:text-foreground disabled:opacity-30";

function SectionRow({ block, name, icon: Icon, phone, start, first, last, onMove, onSection }) {
  const [open, setOpen] = useState(false);
  const key = phoneKey(block);
  const own = phoneSection(phone, block);
  const shown = showsOnPhone(phone, block);
  const said = phoneLines({ sections: { [key]: own } }, () => name).map((line) => line.replace(`${name} `, "").replace(`${name}: `, ""));
  const lines = said.map((line) => line.charAt(0).toUpperCase() + line.slice(1)).join(" · ");
  return (
    <li className="rounded-lg border border-border bg-surface-card">
      <div className="flex items-center gap-2 px-3 py-2">
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-text-secondary" /> : null}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm", shown ? "text-foreground" : "text-text-tertiary")}>{name}</span>
          {lines ? <span className="block truncate text-xs text-text-secondary">{lines}</span> : null}
        </span>
        <Button variant="ghost" size="icon-sm" className={rowButton} disabled={first} aria-label={`Move ${name} up`} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon-sm" className={rowButton} disabled={last} aria-label={`Move ${name} down`} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button>
        {ALWAYS_SHOWN.has(key) ? null : (
          <Button variant="ghost" size="icon-sm" className={rowButton} title={shown ? "Hide on phones" : "Show on phones"} aria-label={`${shown ? "Hide" : "Show"} ${name} on phones`} onClick={() => onSection(key, { show: !shown })}>
            {shown ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </Button>
        )}
        {key === "gallery" || key === "infographics" ? <span className="size-8 shrink-0" /> : (
          <Button variant="ghost" size="icon-sm" className={rowButton} aria-expanded={open} aria-label={`Phone settings for ${name}`} onClick={() => setOpen((now) => !now)}>
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </Button>
        )}
      </div>
      {open ? (
        <div className="grid gap-4 border-t border-border p-3 sm:grid-cols-2">
          {FOLDS.has(key) ? (
            <SettingRow className="py-0 sm:col-span-2" title="Start folded" description="Only the heading shows until someone taps it." checked={own.closed === true} onCheckedChange={(closed) => onSection(key, { closed })} />
          ) : null}
          {COUNTS.has(key) ? (
            <Field label="Shown before Show more">
              <OptionSelect value={own.first ?? AUTO} options={own.first === undefined || FIRST_OPTIONS.some((option) => option.key === own.first) ? FIRST_OPTIONS : [...FIRST_OPTIONS, { key: own.first, label: `First ${own.first}` }]}
                onChange={(value) => onSection(key, { first: value === AUTO ? undefined : value })} />
            </Field>
          ) : null}
          <SectionFrameFields value={own} start={start} onChange={(patch) => onSection(key, patch)} />
        </div>
      ) : null}
    </li>
  );
}

// What the event page does differently on a phone. Everything left alone follows the computer page, so there is only one design to look after.
export function PhoneDesign({ value, theme, blocks, showGallery, event, eventId, titles, onChange }) {
  const phone = resolvePhone(value);
  const set = (patch) => onChange(withPhone(phone, patch));
  const setSection = (key, patch) => onChange(withPhoneSection(phone, key, patch));
  const count = phoneLines(phone).length;

  const layout = phone.layout || theme.layout || "classic";
  const usualLayout = PAGE_LAYOUTS.find((item) => item.key === (theme.layout || "classic"))?.label;
  const page = [...blocks.filter((block) => block.visible !== false), ...(event?.infographics?.length ? [{ id: "infographics", type: "infographics" }] : [])];
  const arranged = (order) => phoneSequence(page, { layout, order, gallery: showGallery && Boolean(event?.gallery?.length) });
  const sections = arranged(phone.order);
  const nameOf = (block) => String(titles?.[block.type] || "").trim() || EXTRA[block.type]?.label || getBlockMeta(block.type)?.label || block.type;
  const move = (index, by) => {
    const keys = sections.map(phoneKey);
    [keys[index], keys[index + by]] = [keys[index + by], keys[index]];
    // Back in the layout's own order, there is nothing left to keep.
    set({ order: keys.join() === arranged().map(phoneKey).join() ? undefined : keys });
  };

  const upload = async (file) => {
    const saved = await uploadEventImage(eventId, file);
    if (!saved?.url) toast.error("Upload failed. Only the event's creator can add media.");
    return saved?.url;
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-secondary">Phones follow the computer page. What you set here changes phones only.</p>
        {count ? <Button size="sm" variant="outline" className="bg-transparent" onClick={() => onChange({})}>Reset All ({count})</Button> : null}
      </div>

      <SectionCard title="Title">
        <div className="grid gap-4 sm:grid-cols-2">
          <PhoneText name="title" phone={phone} onSet={set} placeholder={event?.name || "Event name"} hint="A shorter name for small screens. Tickets and emails keep the full one." />
          <PhonePercent name="titleSize" phone={phone} onSet={set} range={TITLE_SIZE} hint="The longest word always fits the screen." />
          <PhonePick name="titleLines" phone={phone} onSet={set} />
          <PhonePick name="titleAlign" phone={phone} onSet={set} />
        </div>
      </SectionCard>

      <SectionCard title="Top of the page">
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <PhonePick name="layout" phone={phone} onSet={set} auto={`Same as Computer (${usualLayout})`} />
            {HERO_LAYOUTS.includes(layout) ? <PhonePick name="hero" phone={phone} onSet={set} auto="Same as Computer" /> : null}
            <PhonePick name="coverShape" phone={phone} onSet={set} />
            <PhonePick name="coverFocus" phone={phone} onSet={set} />
            <PhonePick name="facts" phone={phone} onSet={set} />
            <PhonePick name="address" phone={phone} onSet={set} hint="The location section always shows the full one." />
          </div>
          <PhoneField label="Picture for phones" own={phone.coverUrl !== undefined} onReset={() => set({ coverUrl: undefined })} hint="Leave empty to use the event's cover.">
            <ImageField value={phone.coverUrl || ""} onChange={(coverUrl) => set({ coverUrl })} onUpload={upload} />
          </PhoneField>
          <SettingsList>
            <SettingRow title="Show the cover picture" checked={phone.cover !== false} onCheckedChange={(on) => set({ cover: on ? undefined : false })} />
            <SettingRow title="Show the tagline" checked={phone.tagline !== false} onCheckedChange={(on) => set({ tagline: on ? undefined : false })} />
            <SettingRow title="Show who hosts it" checked={phone.host !== false} onCheckedChange={(on) => set({ host: on ? undefined : false })} />
          </SettingsList>
        </div>
      </SectionCard>

      <SectionCard title="Single texts" description="The size and style of each text on phones.">
        <TextSizes page="phone" sizes={phone.textSizes} styles={phone.textStyles} usual={resolveSizes(theme.textSizes)} onChange={set} />
      </SectionCard>

      <SectionCard title="Small parts" description="Turn off what phones don't need.">
        <PageParts page="phone" parts={phone.parts} usual={resolveParts(theme.parts)} onChange={(parts) => set({ parts })} />
      </SectionCard>

      <SectionCard
        title="Sections"
        description="Their order on phones, and how each one starts."
        action={phone.order ? <Button size="sm" variant="ghost" onClick={() => set({ order: undefined })}>Reset Order</Button> : null}
      >
        <div className="space-y-4">
          <ul className="space-y-2">
            {sections.map((block, i) => (
              <SectionRow key={block.id} block={block} name={nameOf(block)} icon={EXTRA[block.type]?.icon || getBlockMeta(block.type)?.icon} phone={phone} start={theme.colors?.bg} first={i === 0} last={i === sections.length - 1} onMove={(by) => move(i, by)} onSection={setSection} />
            ))}
          </ul>
          <div className="grid gap-4 sm:grid-cols-2">
            <PhonePercent name="headingSize" phone={phone} onSet={set} range={HEADING_SIZE} />
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Guests, photos and map">
        <div className="grid gap-4 sm:grid-cols-2">
          <PhonePick name="guests" phone={phone} onSet={set} />
          <PhonePick name="guestPhotos" phone={phone} onSet={set} />
          <PhonePick name="gallery" phone={phone} onSet={set} />
          <PhonePick name="map" phone={phone} onSet={set} />
        </div>
        <SettingsList className="mt-5">
          <SettingRow
            title="Guest bios"
            description={phone.guestBios === undefined ? "Follows the setting in Guests." : "Phone only."}
            control={(
              <OptionSelect value={phone.guestBios === undefined ? AUTO : phone.guestBios ? "show" : "hide"} options={[{ key: AUTO, label: "Automatic" }, { key: "show", label: "Show" }, { key: "hide", label: "Hide" }]}
                onChange={(picked) => set({ guestBios: picked === AUTO ? undefined : picked === "show" })} />
            )}
          />
        </SettingsList>
      </SectionCard>

      <SectionCard title="Tickets and buy bar">
        <div className="grid gap-4 sm:grid-cols-2">
          <PhonePick name="tickets" phone={phone} onSet={set} />
          <PhonePick name="buyBar" phone={phone} onSet={set} hint="At the top it sits under the title, then stays in view." />
          <PhoneText name="buyLabel" phone={phone} onSet={set} placeholder={event?.ctas?.primaryLabel || "Get tickets"} />
        </div>
      </SectionCard>
    </>
  );
}
