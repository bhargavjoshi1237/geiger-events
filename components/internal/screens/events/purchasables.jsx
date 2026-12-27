"use client";

import React, { useState } from "react";
import {
  Plus,
  Trash2,
  ShoppingBag,
  Hash,
  Filter,
  Check,
} from "lucide-react";

import { EditorSectionHeader, Field, SectionEmpty } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { Switch } from "@geiger/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { cn } from "@/lib/utils";
import { ItemCard } from "./item_card";
import { useEventConfig } from "@/lib/events/use-event-config";
import { TIME_BANDS, bandLabel, EMPTY_SLOT } from "@/lib/events/slots";
import { EMPTY_PURCHASABLE, EMPTY_SHOWIF } from "@/lib/events/purchasables";

function priceLabel(price) {
  const n = Number(price) || 0;
  return n > 0 ? `$${n.toLocaleString("en-US")}` : "Free";
}

function conditionSummary(showIf, { slots }) {
  const s = { ...EMPTY_SHOWIF, ...(showIf || {}) };
  const parts = [];
  if (s.bands?.length) parts.push(s.bands.map(bandLabel).join("/"));
  if (s.slotIds?.length) {
    const names = s.slotIds
      .map((id) => slots.find((x) => x.id === id)?.label)
      .filter(Boolean);
    parts.push(names.length ? names.join(", ") : `${s.slotIds.length} slots`);
  }
  if (s.tickets !== "all" && Array.isArray(s.tickets) && s.tickets.length)
    parts.push(`${s.tickets.length} ticket${s.tickets.length > 1 ? "s" : ""}`);
  if (s.minQty != null) parts.push(`≥${s.minQty} tickets`);
  if (s.maxQty != null) parts.push(`≤${s.maxQty} tickets`);
  if (s.membersOnly) parts.push("members");
  if (s.cutoffHours != null) parts.push(`${s.cutoffHours}h before`);
  if (!parts.length) return "Always shown";
  return `${s.match === "any" ? "Any of" : "When"}: ${parts.join(" · ")}`;
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary/15 text-foreground"
          : "border-border bg-surface-card text-muted-foreground hover:bg-surface-active",
      )}
    >
      {active ? <Check className="h-3 w-3 text-primary" /> : null}
      {children}
    </button>
  );
}

// Looks like the app's tabs, but several can be on at once.
function MultiTabs({ label, options, value = [], onToggle }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-1 overflow-x-auto rounded-lg border border-border bg-surface-subtle p-1"
    >
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <Button
            key={o.value}
            type="button"
            variant="ghost"
            size="sm"
            title={o.hint}
            aria-pressed={on}
            onClick={() => onToggle(o.value)}
            className={cn(
              "h-8 min-w-max flex-1 rounded-md px-3 text-sm font-medium",
              on
                ? "bg-background text-foreground shadow-sm hover:bg-background dark:bg-surface-hover dark:hover:bg-surface-hover"
                : "text-text-secondary hover:bg-surface-hover hover:text-foreground dark:hover:bg-surface-card",
            )}
          >
            {o.label}
          </Button>
        );
      })}
    </div>
  );
}

// One option: text on the left, switch centred on the right. Its own controls open underneath while it is on.
function OptionRow({ id, title, description, checked, onCheckedChange, children }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="min-w-0 cursor-pointer select-none">
          <span className="block text-sm font-medium text-foreground">{title}</span>
          <span className="mt-0.5 block text-xs text-text-secondary">{description}</span>
        </label>
        <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} className="shrink-0" />
      </div>
      {checked && children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

function PurchasableDialog({ open, onOpenChange, tickets, slots, siblings, initial, onSave }) {
  const [draft, setDraft] = useState(EMPTY_PURCHASABLE);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraft(
        initial
          ? { ...EMPTY_PURCHASABLE, ...initial, showIf: { ...EMPTY_SHOWIF, ...(initial.showIf || {}) } }
          : { ...EMPTY_PURCHASABLE, showIf: { ...EMPTY_SHOWIF } },
      );
    }
  }

  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));
  const setCond = (key, value) =>
    setDraft((d) => ({ ...d, showIf: { ...d.showIf, [key]: value } }));
  const patchCond = (patch) =>
    setDraft((d) => ({ ...d, showIf: { ...d.showIf, ...patch } }));

  const allowMultiple = draft.pickType === "quantity";
  const setAllowMultiple = (on) =>
    setDraft((d) => ({ ...d, pickType: on ? "quantity" : "toggle" }));

  const toggleInArray = (key, val) =>
    setDraft((d) => {
      const cur = Array.isArray(d.showIf[key]) ? d.showIf[key] : [];
      const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      return { ...d, showIf: { ...d.showIf, [key]: next } };
    });

  const ticketsAll = draft.showIf.tickets === "all";
  const toggleTicket = (id) =>
    setDraft((d) => {
      const cur = Array.isArray(d.showIf.tickets) ? d.showIf.tickets : [];
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      return { ...d, showIf: { ...d.showIf, tickets: next.length ? next : "all" } };
    });

  // Which condition rules are switched on (drives the checkbox rows).
  const bandsOn = (draft.showIf.bands || []).length > 0;
  const slotIdsOn = (draft.showIf.slotIds || []).length > 0;
  const ticketsOn =
    !ticketsAll && Array.isArray(draft.showIf.tickets) && draft.showIf.tickets.length > 0;
  const qtyOn = draft.showIf.minQty != null || draft.showIf.maxQty != null;
  const cutoffOn = draft.showIf.cutoffHours != null;
  const requiresOn = Boolean(draft.showIf.requiresPurchasableId);
  const excludesOn = Boolean(draft.showIf.excludesPurchasableId);

  const activeCount = [
    bandsOn,
    slotIdsOn,
    ticketsOn,
    qtyOn,
    cutoffOn,
    requiresOn,
    excludesOn,
    Boolean(draft.showIf.membersOnly),
  ].filter(Boolean).length;

  const submit = () => {
    if (!draft.name.trim()) {
      flagField("Name", "Give the purchasable a name.");
      return;
    }
    onSave({
      name: draft.name.trim(),
      description: draft.description.trim(),
      image: draft.image?.trim() || "",
      price: Number(draft.price) || 0,
      priceType: draft.priceType,
      pickType: draft.pickType,
      required: Boolean(draft.required),
      stock:
        draft.stock === "" || draft.stock == null ? null : Number(draft.stock) || null,
      maxPerOrder:
        draft.maxPerOrder === "" || draft.maxPerOrder == null
          ? null
          : Number(draft.maxPerOrder) || null,
      enabled: Boolean(draft.enabled),
      showIf: {
        match: draft.showIf.match === "any" ? "any" : "all",
        bands: draft.showIf.bands || [],
        slotIds: draft.showIf.slotIds || [],
        tickets: draft.showIf.tickets,
        minQty:
          draft.showIf.minQty === "" || draft.showIf.minQty == null
            ? null
            : Number(draft.showIf.minQty) || null,
        maxQty:
          draft.showIf.maxQty === "" || draft.showIf.maxQty == null
            ? null
            : Number(draft.showIf.maxQty) || null,
        membersOnly: Boolean(draft.showIf.membersOnly),
        cutoffHours:
          draft.showIf.cutoffHours === "" || draft.showIf.cutoffHours == null
            ? null
            : Number(draft.showIf.cutoffHours) || null,
        requiresPurchasableId: draft.showIf.requiresPurchasableId || null,
        excludesPurchasableId: draft.showIf.excludesPurchasableId || null,
      },
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-lg flex-col overflow-hidden bg-background">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit purchasable" : "Add purchasable"}</DialogTitle>
          <DialogDescription>
            An add-on shown after ticket details. Conditions control exactly when
            a buyer sees it.
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-6 -my-1 min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-1">
          <div className="grid gap-5">
            <Field label="Name" htmlFor="pur-name">
              <Input
                id="pur-name"
                value={draft.name}
                onChange={(e) => set("name")(e.target.value)}
                placeholder="e.g. Fancy dinner"
                autoFocus
              />
            </Field>
            <Field label="Description" hint="Optional" htmlFor="pur-desc">
              <Textarea
                id="pur-desc"
                rows={2}
                value={draft.description}
                onChange={(e) => set("description")(e.target.value)}
                placeholder="Shown beneath the name at checkout."
              />
            </Field>

            <Field label="Price" htmlFor="pur-price" hint="Leave at 0 for a free add-on">
              <div className="relative w-full">
                <span
                  className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-sm text-text-secondary"
                  style={{ left: "var(--input-box-padding-x, 0.75rem)" }}
                >
                  $
                </span>
                {/* @geiger/ui's Input pins padding-x with !important, so a pl-*
                    utility is silently dropped and the $ lands on the text. The
                    [data-lead] rule in globals.css reserves the gutter instead —
                    same trick icon_input.jsx uses for leading icons. */}
                <Input
                  id="pur-price"
                  type="number"
                  min={0}
                  inputMode="decimal"
                  value={draft.price}
                  onChange={(e) => set("price")(e.target.value)}
                  data-lead=""
                  className="w-full tabular-nums"
                  placeholder="0"
                />
              </div>
            </Field>
          </div>

          <div className="space-y-5">
            <OptionRow
              id="pur-multiple"
              title="Allow buying multiple"
              description="Buyers get a quantity stepper for this item."
              checked={allowMultiple}
              onCheckedChange={setAllowMultiple}
            >
              <Field label="Max quantity per item" hint="Leave empty for no limit">
                <Input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={draft.maxPerOrder ?? ""}
                  onChange={(e) => set("maxPerOrder")(e.target.value)}
                  className="tabular-nums"
                  placeholder="No limit"
                />
              </Field>
            </OptionRow>
            <OptionRow
              id="pur-required"
              title="Required to check out"
              description="Buyers cannot finish checkout without picking it."
              checked={draft.required}
              onCheckedChange={(v) => set("required")(v)}
            />
            <OptionRow
              id="pur-available"
              title="Available"
              description="Turn off to hide this add-on without deleting it."
              checked={draft.enabled}
              onCheckedChange={(v) => set("enabled")(v)}
            />
          </div>

          <div className="-mx-6 space-y-6 border-t border-border px-6 pt-8">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-base font-semibold text-foreground">Conditions</p>
                <p className="mt-0.5 text-xs text-text-secondary">
                  {activeCount
                    ? `${activeCount} rule${activeCount > 1 ? "s" : ""} on: shown when ${
                        draft.showIf.match === "any" ? "any rule" : "every rule"
                      } passes.`
                    : "No rules on. This add-on is shown to everyone."}
                </p>
              </div>
              <Select
                value={draft.showIf.match}
                onValueChange={(v) => setCond("match", v)}
              >
                <SelectTrigger aria-label="Match any or every rule" className="h-8 w-32 shrink-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Match all</SelectItem>
                  <SelectItem value="any">Match any</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-5">
              <OptionRow
                id="cnd-band"
                title="Time band"
                description="Only offer it during these parts of the day. Pick one or more."
                checked={bandsOn}
                onCheckedChange={(on) => patchCond({ bands: on ? [TIME_BANDS[0].value] : [] })}
              >
                <MultiTabs
                  label="Parts of the day"
                  options={TIME_BANDS}
                  value={draft.showIf.bands}
                  onToggle={(band) => toggleInArray("bands", band)}
                />
              </OptionRow>

              {slots.length ? (
                <OptionRow
                  id="cnd-slots"
                  title="Specific slots"
                  description="Only offer it for these slots."
                  checked={slotIdsOn}
                  onCheckedChange={(on) =>
                    patchCond({ slotIds: on && slots.length ? [slots[0].id] : [] })
                  }
                >
                  <div className="flex flex-wrap gap-2">
                    {slots.map((s) => (
                      <Chip
                        key={s.id}
                        active={draft.showIf.slotIds?.includes(s.id)}
                        onClick={() => toggleInArray("slotIds", s.id)}
                      >
                        {s.label}
                      </Chip>
                    ))}
                  </div>
                </OptionRow>
              ) : null}

              {tickets.length ? (
                <OptionRow
                  id="cnd-tickets"
                  title="Ticket types"
                  description="Only offer it to buyers holding these tickets."
                  checked={ticketsOn}
                  onCheckedChange={(on) =>
                    patchCond({ tickets: on && tickets.length ? [tickets[0].id] : "all" })
                  }
                >
                  <div className="flex flex-wrap gap-2">
                    {tickets.map((t) => (
                      <Chip
                        key={t.id}
                        active={
                          !ticketsAll &&
                          Array.isArray(draft.showIf.tickets) &&
                          draft.showIf.tickets.includes(t.id)
                        }
                        onClick={() => toggleTicket(t.id)}
                      >
                        {t.name}
                      </Chip>
                    ))}
                  </div>
                </OptionRow>
              ) : null}

              <OptionRow
                id="cnd-qty"
                title="Tickets in cart"
                description="Show it only between a minimum and maximum cart size."
                checked={qtyOn}
                onCheckedChange={(on) =>
                  patchCond({ minQty: on ? "" : null, maxQty: on ? "" : null })
                }
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Minimum" hint="Leave empty for no minimum">
                    <Input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={draft.showIf.minQty ?? ""}
                      onChange={(e) => setCond("minQty", e.target.value)}
                      className="tabular-nums"
                      placeholder="Any"
                    />
                  </Field>
                  <Field label="Maximum" hint="Leave empty for no maximum">
                    <Input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={draft.showIf.maxQty ?? ""}
                      onChange={(e) => setCond("maxQty", e.target.value)}
                      className="tabular-nums"
                      placeholder="Any"
                    />
                  </Field>
                </div>
              </OptionRow>

              <OptionRow
                id="cnd-cutoff"
                title="Cut-off before the slot"
                description="Hide it once the slot is closer than this many hours."
                checked={cutoffOn}
                onCheckedChange={(on) => patchCond({ cutoffHours: on ? 24 : null })}
              >
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={draft.showIf.cutoffHours ?? ""}
                    onChange={(e) => setCond("cutoffHours", e.target.value)}
                    className="tabular-nums"
                    placeholder="24"
                  />
                  <span className="shrink-0 text-xs text-text-secondary">hours before</span>
                </div>
              </OptionRow>

              {siblings.length ? (
                <>
                  <OptionRow
                    id="cnd-requires"
                    title="Requires another add-on"
                    description="Only show it once that add-on is in the cart."
                    checked={requiresOn}
                    onCheckedChange={(on) =>
                      patchCond({ requiresPurchasableId: on ? siblings[0].id : null })
                    }
                  >
                    <Select
                      value={draft.showIf.requiresPurchasableId || "none"}
                      onValueChange={(v) => setCond("requiresPurchasableId", v === "none" ? null : v)}
                    >
                      <SelectTrigger aria-label="Pick an add-on" className="w-full">
                        <SelectValue placeholder="Pick an add-on" />
                      </SelectTrigger>
                      <SelectContent>
                        {siblings.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </OptionRow>

                  <OptionRow
                    id="cnd-excludes"
                    title="Excludes another add-on"
                    description="Hide it whenever that add-on is in the cart."
                    checked={excludesOn}
                    onCheckedChange={(on) =>
                      patchCond({ excludesPurchasableId: on ? siblings[0].id : null })
                    }
                  >
                    <Select
                      value={draft.showIf.excludesPurchasableId || "none"}
                      onValueChange={(v) => setCond("excludesPurchasableId", v === "none" ? null : v)}
                    >
                      <SelectTrigger aria-label="Pick an add-on" className="w-full">
                        <SelectValue placeholder="Pick an add-on" />
                      </SelectTrigger>
                      <SelectContent>
                        {siblings.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </OptionRow>
                </>
              ) : null}

              <OptionRow
                id="cnd-members"
                title="Members only"
                description="Only signed-in members see this add-on."
                checked={Boolean(draft.showIf.membersOnly)}
                onCheckedChange={(on) => patchCond({ membersOnly: on })}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={submit}
          >
            {initial ? "Save Purchasable" : "Add Purchasable"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PurchasablesSection({ event, headerItem }) {
  const [purchasables, , savePurchasables] = useEventConfig(event, "purchasables", []);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const tickets = (Array.isArray(event.tickets) ? event.tickets : [])
    .filter((t) => t && t.id)
    .map((t) => ({ id: String(t.id), name: t.name || "Untitled" }));
  const slots = (Array.isArray(event.slots) ? event.slots : [])
    .map((s) => ({ ...EMPTY_SLOT, ...s }))
    .filter((s) => s.id);

  const add = (item) =>
    savePurchasables([...purchasables, { ...item, id: `pur_${Date.now()}` }], {
      successMsg: "Purchasable added.",
    });
  const update = (index, item) =>
    savePurchasables(
      purchasables.map((p, i) => (i === index ? { ...p, ...item } : p)),
      { successMsg: "Purchasable updated." },
    );
  const remove = (index) =>
    savePurchasables(purchasables.filter((_, i) => i !== index), {
      successMsg: "Purchasable removed.",
    });
  const toggleEnabled = (index) =>
    savePurchasables(
      purchasables.map((p, i) => (i === index ? { ...p, enabled: !(p.enabled !== false) } : p)),
    );
  const move = (index, dir) => {
    const ni = index + dir;
    if (ni < 0 || ni >= purchasables.length) return;
    const copy = [...purchasables];
    [copy[index], copy[ni]] = [copy[ni], copy[index]];
    savePurchasables(copy);
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Purchasables"}
        description={
          headerItem?.desc ||
          "Conditional add-ons shown after ticket details. Surfaced only when your rules (time slot, ticket, quantity…) match."
        }
        action={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="h-4 w-4" /> Add Purchasable
          </Button>
        }
      />

      {purchasables.length ? (
        <div className="space-y-3">
          {purchasables.map((raw, i) => {
            const p = { ...EMPTY_PURCHASABLE, ...raw };
            const enabled = p.enabled !== false;
            return (
              <ItemCard
                key={p.id || i}
                icon={ShoppingBag}
                noun="purchasable"
                title={p.name}
                description={p.description}
                price={priceLabel(p.price)}
                meta={[
                  { icon: Filter, label: conditionSummary(p.showIf, { slots }) },
                  p.pickType === "quantity" && {
                    icon: Hash,
                    label: p.maxPerOrder ? `Up to ${p.maxPerOrder} per order` : "Any quantity",
                  },
                  p.required && { icon: Check, label: "Required" },
                ]}
                enabled={enabled}
                onToggle={() => toggleEnabled(i)}
                onEdit={() => setEditing({ index: i, item: p })}
                onMove={(dir) => move(i, dir)}
                isFirst={i === 0}
                isLast={i === purchasables.length - 1}
                onDelete={() => setDeleteTarget(i)}
              />
            );
          })}
        </div>
      ) : (
        <SectionEmpty
          icon={ShoppingBag}
          title="No purchasables yet"
          description="Add extras that only appear when a buyer matches your rules."
          actionLabel="Create Purchasable"
          onAction={() => setAddOpen(true)}
        />
      )}

      <PurchasableDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        tickets={tickets}
        slots={slots}
        siblings={purchasables.filter((p) => p.id).map((p) => ({ id: p.id, name: p.name }))}
        onSave={add}
      />
      <PurchasableDialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        tickets={tickets}
        slots={slots}
        siblings={purchasables
          .filter((p) => p.id && p.id !== editing?.item?.id)
          .map((p) => ({ id: p.id, name: p.name }))}
        initial={editing?.item}
        onSave={(item) => {
          update(editing.index, item);
          setEditing(null);
        }}
      />

      <Dialog
        open={deleteTarget != null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete purchasable</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget != null ? purchasables[deleteTarget]?.name : ""}
              </span>
              ? This action can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                remove(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default PurchasablesSection;
