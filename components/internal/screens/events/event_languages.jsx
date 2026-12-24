"use client";

import React, { useState } from "react";
import { ExternalLink, Languages, Loader2, Pencil, Plus, Trash2 } from "lucide-react";

import { DataTable, EditorSectionHeader, Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { useConfirm, useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { ActionMenu } from "@geiger/ui/action-menu";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Textarea } from "@geiger/ui/textarea";
import { eventLanguages, PAGE_LANGUAGES, TRANSLATED_FIELDS, TRANSLATED_LISTS, translationProgress } from "@/lib/events/page_text";
import { publicEventUrl } from "@/lib/events/public_url";
import { useEventConfig } from "@/lib/events/use-event-config";

const LABELS = {
  name: "Event name", summary: "Summary", description: "Description",
  highlights: "What to expect", schedule: "Schedule", faq: "FAQ",
  title: "Title", detail: "Detail", q: "Question", a: "Answer",
};
const LONG = new Set(["summary", "description", "detail", "a"]);
const filled = (value) => Boolean(String(value || "").trim());

function Words({ label, source, value, onChange, long }) {
  const Box = long ? Textarea : Input;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="min-w-0">
        <p className="mb-1.5 text-sm font-medium text-foreground">{label}</p>
        <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-secondary">{source}</p>
      </div>
      <Field label={`${label}, translated`}><Box value={value || ""} onChange={(e) => onChange(e.target.value)} className={long ? "min-h-[96px]" : undefined} placeholder="Left empty, the original shows" /></Field>
    </div>
  );
}

function TranslateDialog({ event, language, words: saved, onSave, onClose }) {
  const [words, setWords] = useState(saved || {});
  const [busy, setBusy] = useState(false);
  const { leave, dialog } = useUnsavedGuard(JSON.stringify(words) !== JSON.stringify(saved || {}));
  const setItem = (field, id, key, value) => setWords((w) => ({ ...w, [field]: { ...w[field], [id]: { ...w[field]?.[id], [key]: value } } }));
  const lists = Object.entries(TRANSLATED_LISTS).map(([field, keys]) => [field, keys, (Array.isArray(event[field]) ? event[field] : []).filter((item) => item?.id && keys.some((key) => filled(item[key])))]).filter(([, , items]) => items.length);
  const save = async () => {
    setBusy(true);
    const ok = await onSave(words);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? null : leave(onClose))}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Translate into {language.name}</DialogTitle>
          <DialogDescription>Buttons and headings are translated already. These are your own words.</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 space-y-8 overflow-y-auto px-1 py-1">
          <div className="space-y-5">
            {TRANSLATED_FIELDS.filter((field) => filled(event[field])).map((field) => (
              <Words key={field} label={LABELS[field]} source={event[field]} value={words[field]} long={LONG.has(field)} onChange={(value) => setWords((w) => ({ ...w, [field]: value }))} />
            ))}
          </div>
          {lists.map(([field, keys, items]) => (
            <section key={field} className="space-y-5" aria-label={LABELS[field]}>
              <h3 className="text-sm font-semibold text-foreground">{LABELS[field]}</h3>
              {items.map((item) => (
                <div key={item.id} className="space-y-4 border-b border-border pb-5 last:border-0 last:pb-0">
                  {keys.filter((key) => filled(item[key])).map((key) => (
                    <Words key={key} label={LABELS[key] || LABELS.description} source={item[key]} value={words[field]?.[item.id]?.[key]} long={LONG.has(key) || key === "description"} onChange={(value) => setItem(field, item.id, key, value)} />
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => leave(onClose)}>Cancel</Button>
          <Button disabled={busy} onClick={save}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save</Button>
        </DialogFooter>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}

const toStored = (list) => list.map(({ locale, name, isDefault }) => ({ id: locale, locale, name, isDefault: Boolean(isDefault) }));

export function LocalizationSection({ event, headerItem }) {
  const [stored, , saveLanguages] = useEventConfig(event, "languages", []);
  const [translations, , saveTranslations] = useEventConfig(event, "translations", {});
  const [adding, setAdding] = useState("");
  const [open, setOpen] = useState("");
  const { confirm, dialog } = useConfirm();
  const languages = eventLanguages({ languages: stored });
  const left = PAGE_LANGUAGES.filter((p) => !languages.some((l) => l.locale === p.locale));
  const editing = languages.find((l) => l.locale === open);

  const add = async () => {
    const language = PAGE_LANGUAGES.find((l) => l.locale === adding);
    setAdding("");
    if (language && (await saveLanguages(toStored([...languages, language]), { successMsg: `${language.name} added.` }))) setOpen(language.locale);
  };
  const remove = async (language) => {
    if (!(await confirm({ title: `Remove ${language.name}?`, description: "Guests can't pick it any more. Your translation is kept in case you add it again.", action: "Remove" }))) return;
    saveLanguages(toStored(languages.filter((l) => l.locale !== language.locale)), { successMsg: `${language.name} removed.` });
  };
  const makeDefault = (language) => saveLanguages(toStored(languages.map((l) => ({ ...l, isDefault: l.locale === language.locale }))), { successMsg: `${language.name} is the default now.` });

  const columns = [
    { key: "name", header: "Language", render: (l) => <span className="flex items-center gap-2 font-medium text-foreground">{l.name}{l.isDefault ? <Badge variant="neutral">Default</Badge> : null}</span> },
    {
      key: "progress", header: "Your words",
      render: (l) => {
        if (l.isDefault) return <span className="text-text-secondary">As you wrote them</span>;
        const { done, total } = translationProgress({ ...event, translations }, l.locale);
        return <span className="tabular-nums text-text-secondary">{total ? `${done} of ${total} translated` : "Nothing to translate yet"}</span>;
      },
    },
    {
      key: "actions", header: "", align: "right",
      render: (l) => (l.isDefault ? null : (
        <span className="flex justify-end gap-1">
          <Button size="sm" variant="outline" onClick={() => setOpen(l.locale)}><Pencil className="h-4 w-4" /> Translate</Button>
          <ActionMenu
            label={`${l.name} actions`}
            items={[
              { key: "view", label: "View Page", icon: ExternalLink, onSelect: () => window.open(`${publicEventUrl(event?.id || "")}?lang=${l.locale}`, "_blank", "noopener") },
              { key: "default", label: "Make Default", icon: Languages, onSelect: () => makeDefault(l) },
              { key: "remove", label: "Remove", icon: Trash2, onSelect: () => remove(l) },
            ]}
          />
        </span>
      )),
    },
  ];

  return (
    <div className="space-y-6">
      <EditorSectionHeader title={headerItem?.label || "Localization"} description={headerItem?.desc} />
      <DataTable columns={columns} data={languages} getRowKey={(l) => l.locale} />
      {left.length ? (
        <SectionCard title="Add a language" description="Guests get a language menu on the event page. The default is the language you write the event in.">
          <div className="flex flex-wrap gap-2">
            <Select value={adding} onValueChange={setAdding}>
              <SelectTrigger aria-label="Language to add" className="w-56"><SelectValue placeholder="Choose a language" /></SelectTrigger>
              <SelectContent>{left.map((l) => <SelectItem key={l.locale} value={l.locale}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
            <Button disabled={!adding} onClick={add}><Plus className="h-4 w-4" /> Add</Button>
          </div>
        </SectionCard>
      ) : null}
      <p className="text-sm text-text-secondary">Checkout and emails are in English only.</p>
      {editing ? <TranslateDialog key={open} event={event} language={editing} words={translations[open]} onClose={() => setOpen("")} onSave={(words) => saveTranslations({ ...translations, [open]: words }, { successMsg: "Translation saved." })} /> : null}
      {dialog}
    </div>
  );
}
