"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BadgeDollarSign, ChevronRight, Copy, Plus, Trash2 } from "lucide-react";

import {
  MainScreenWrapper,
  SecondaryScreenWrapper,
} from "@/components/internal/shared/screen_wrappers";
import { EditorHeader } from "@/components/internal/shared/editor_shell";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  SectionCard,
  SettingRow,
  SettingsList,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { useEventCurrency, useProjectCurrency } from "@/components/internal/screens/orders/use_project_currency";
import { LoadingArea } from "@/components/internal/workspace/workspace_states";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { listEvents } from "@/lib/supabase/events";
import { useAddons } from "@/context/addons-context";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Checkbox } from "@geiger/ui/checkbox";
import { programPhase, ticketKey, typeRate, withTypeRate } from "@/lib/conference/affiliate_money";
import { ticketDiscountIds } from "@/lib/events/discount_rules";
import { publicEventUrl } from "@/lib/events/public_url";
import { dateToWall, fmtDayOf, hmToMinutes, minutesToHm, safeZone, wallToDate } from "@/lib/meetings/time";
import { moneyTotals } from "@/lib/orders/money";
import { listRecords } from "@/lib/supabase/ticketing";
import { listAffiliates, listLinkFigures } from "../lib/affiliates";
import { refreshTiers } from "../lib/commissions";
import {
  createEnrolment,
  createProgram,
  createProgramFromTemplate,
  createTier,
  listEnrolments,
  listPrograms,
  listTemplates,
  listTiers,
  softDeleteEnrolment,
  softDeleteProgram,
  softDeleteTier,
  updateEnrolment,
  updateProgram,
  updateTier,
} from "../lib/programs";
import {
  COMMISSION_BASE_OPTIONS,
  DISCOUNT_HANDLING_OPTIONS,
  formatRate,
  money,
  PROGRAM_STATUS_FILTER_OPTIONS,
  PROGRAM_STATUS_MAP,
  RATE_MODEL_OPTIONS,
  slugify,
} from "../lib/constants";

// One program per event, with its own rates, tiers, limits and people. The open one is in the address (?record=<id>).
const NO_CODE = "none";
const AUTO = "auto";

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "ended", label: "Ended" },
];

// A number that saves when you leave the field, not on every key.
function NumberField({ value, onSave, empty = null, ...props }) {
  const [draft, setDraft] = useState(null);
  return (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      {...props}
      value={draft ?? value ?? ""}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== String(value ?? "")) onSave(draft === "" ? empty : Math.max(Number(props.min) || 0, Number(draft) || 0));
        setDraft(null);
      }}
    />
  );
}

const wallText = (iso, zone) => {
  const wall = iso ? dateToWall(iso, zone) : null;
  return wall ? `${wall.date}T${minutesToHm(wall.minutes)}` : "";
};

// A moment on the event's own clock. Saves when you leave the field; clearing it takes the date off.
function MomentField({ value, zone, onSave, ...props }) {
  const [draft, setDraft] = useState(null);
  const saved = wallText(value, zone);
  const save = () => {
    if (draft !== null && draft !== saved) {
      const [date, time] = draft.split("T");
      const at = draft ? wallToDate(date, hmToMinutes(String(time || "").slice(0, 5)) ?? 0, zone) : null;
      onSave(at ? at.toISOString() : null);
    }
    setDraft(null);
  };
  return <Input type="datetime-local" {...props} value={draft ?? saved} onChange={(e) => setDraft(e.target.value)} onBlur={save} />;
}

// The rates a tier pays for single tickets. Opens by itself when there are any, and stays as the person leaves it.
function TicketRates({ tier, tickets, code, leftOut, onSave }) {
  const rates = tier.ticketTypeRates;
  const [open] = useState(() => tickets.some((t) => typeRate(rates, t) !== null));
  const percent = tier.rateModel === "percent";
  return (
    <details className="group sm:col-span-full" open={open}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-text-secondary hover:text-foreground sm:min-h-9 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
        Different rate for a ticket
      </summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tickets.map((t) => (
          <Field key={ticketKey(t)} label={t.name || "Ticket"} hint={leftOut(t) ? "Left out under Rules, so it earns nothing." : undefined}>
            <NumberField
              value={typeRate(rates, t)}
              max={percent ? 100 : undefined}
              placeholder={formatRate(tier.rateModel, tier.rateValue, code)}
              onSave={(v) => onSave(withTypeRate(rates, t, v !== null && percent ? Math.min(100, v) : v))}
            />
          </Field>
        ))}
      </div>
      <p className="mt-2 text-xs text-text-tertiary">
        Leave a ticket empty to use the tier&apos;s own rate. {tier.rateModel === "flat_per_order" ? "An order with several kinds of tickets pays the highest one, once." : "Each ticket in an order earns at its own rate."} Ticket packages use the tier&apos;s rate.
      </p>
    </details>
  );
}

// --- Program editor ----------------------------------------------------------

const linkSummary = (f) => (f ? `${f.clicks} ${f.clicks === 1 ? "visit" : "visits"}, ${f.orders} ${f.orders === 1 ? "order" : "orders"}${f.earned.length ? `, ${moneyTotals(f.earned, (e) => e.amount)} earned` : ""}` : "No visits yet");

function ProgramDetail({ program, events, onBack, onChange, onDeleted }) {
  const { projectId } = useProject();
  const [tiers, setTiers] = useState([]);
  const [enrolments, setEnrolments] = useState([]);
  const [affiliates, setAffiliates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [enrolDraft, setEnrolDraft] = useState({ affiliateId: "", tierId: "", code: "" });
  const [figures, setFigures] = useState({});
  const [coupons, setCoupons] = useState([]);
  const { confirm, dialog } = useConfirm();

  const event = useMemo(
    () => events.find((e) => e.id === program.eventId) || null,
    [events, program.eventId],
  );

  const code = useEventCurrency(event);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listTiers(program.id),
      listEnrolments(program.id),
      listAffiliates(projectId),
      listLinkFigures(projectId, program.id),
      listRecords(projectId, "discount"),
    ]).then(([t, e, a, f, c]) => {
      if (!alive) return;
      setTiers(t ?? []);
      setEnrolments(e ?? []);
      setAffiliates(a ?? []);
      setFigures(f ?? {});
      setCoupons((c ?? []).filter((x) => x.kind === "coupon" && x.config?.code));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [program.id, projectId]);

  // Only codes that a ticket of this event accepts can bring a sale.
  const accepted = useMemo(() => {
    const ids = new Set((event?.tickets || []).flatMap((t) => ticketDiscountIds(t)).map(String));
    return coupons.filter((c) => ids.has(String(c.id))).map((c) => c.config.code);
  }, [event, coupons]);
  const reloadTiers = async () => {
    const res = await refreshTiers(projectId, program.id);
    if (!res.error && res.moved) setEnrolments((await listEnrolments(program.id)) ?? []);
  };

  // Persist one program field, optimistically, and lift it back to the list.
  const patchProgram = async (patch) => {
    const previous = { ...program };
    onChange({ ...program, ...patch });
    const saved = await updateProgram(program.id, patch);
    if (!saved) {
      onChange(previous);
      toast.error("Couldn't save that change.");
    } else if (patch.autoTiers || patch.autoTierWindowDays) reloadTiers();
  };

  const handleAddTier = async () => {
    const rank = tiers.length;
    const optimistic = {
      id: crypto.randomUUID(),
      programId: program.id,
      name: `Tier ${rank + 1}`,
      rank,
      thresholdSales: 0,
      thresholdRevenue: 0,
      rateModel: "percent",
      rateValue: 10,
      ticketTypeRates: {},
    };
    setTiers((prev) => [...prev, optimistic]);
    const created = await createTier(program.id, optimistic);
    if (created) {
      setTiers((prev) => prev.map((t) => (t.id === created.id ? created : t)));
    } else {
      setTiers((prev) => prev.filter((t) => t.id !== optimistic.id));
      toast.error("Couldn't add that tier.");
    }
  };

  const handleTierChange = async (tier, patch) => {
    const previous = { ...tier };
    setTiers((prev) => prev.map((t) => (t.id === tier.id ? { ...t, ...patch } : t)));
    const saved = await updateTier(tier.id, patch);
    if (!saved) {
      setTiers((prev) => prev.map((t) => (t.id === tier.id ? previous : t)));
      toast.error("Couldn't save that tier.");
    } else if (program.autoTiers && "thresholdSales" in patch) reloadTiers();
  };

  const handleTierDelete = async (tier) => {
    const on = enrolments.filter((e) => e.tierId === tier.id).length;
    if (on && !(await confirm({ title: `Remove ${tier.name}?`, description: `${on} ${on === 1 ? "affiliate is" : "affiliates are"} on this tier. Without another tier they earn nothing.`, action: "Remove", destructive: true }))) return;
    const snapshot = tiers;
    setTiers((prev) => prev.filter((t) => t.id !== tier.id));
    const ok = await softDeleteTier(tier.id);
    if (!ok) {
      setTiers(snapshot);
      toast.error("Couldn't remove that tier.");
    }
  };

  const handleEnrol = async () => {
    if (!enrolDraft.affiliateId) return flagField("Affiliate", "Choose who to add.");
    if (enrolments.some((e) => e.affiliateId === enrolDraft.affiliateId)) {
      return flagField("Affiliate", "They're already in this program.");
    }
    const affiliate = affiliates.find((a) => a.id === enrolDraft.affiliateId);
    const optimistic = {
      id: crypto.randomUUID(),
      programId: program.id,
      affiliateId: enrolDraft.affiliateId,
      tierId: enrolDraft.tierId || tiers[0]?.id || null,
      refSlug: affiliate?.slug || slugify(affiliate?.name),
      code: enrolDraft.code || null,
      tierLocked: Boolean(program.autoTiers && enrolDraft.tierId),
      status: "active",
      affiliate: affiliate
        ? { id: affiliate.id, name: affiliate.name, email: affiliate.email }
        : null,
    };
    setEnrolments((prev) => [optimistic, ...prev]);
    const created = await createEnrolment(program.id, optimistic);
    if (created) {
      setEnrolments((prev) =>
        prev.map((e) => (e.id === created.id ? created : e)),
      );
      setEnrolDraft({ affiliateId: "", tierId: "", code: "" });
      setEnrolOpen(false);
      toast.success("Added. Copy their link, or email them their page under Affiliates.");
    } else {
      setEnrolments((prev) => prev.filter((e) => e.id !== optimistic.id));
      toast.error("Couldn't add that affiliate. Someone else in this program may already have that code or link name.");
    }
  };

  const handleEnrolmentChange = async (enrolment, patch) => {
    const previous = { ...enrolment };
    setEnrolments((prev) =>
      prev.map((e) => (e.id === enrolment.id ? { ...e, ...patch } : e)),
    );
    const saved = await updateEnrolment(enrolment.id, patch);
    if (!saved) {
      setEnrolments((prev) =>
        prev.map((e) => (e.id === enrolment.id ? previous : e)),
      );
      toast.error("Couldn't save that enrolment.");
    }
  };

  const handleEnrolmentRemove = async (enrolment) => {
    if (!(await confirm({ title: `Take ${enrolment.affiliate?.name || "this affiliate"} out?`, description: "Their link for this event stops earning. What they earned already stays.", action: "Take out", destructive: true }))) return;
    const snapshot = enrolments;
    setEnrolments((prev) => prev.filter((e) => e.id !== enrolment.id));
    const ok = await softDeleteEnrolment(enrolment.id);
    if (!ok) {
      setEnrolments(snapshot);
      toast.error("Couldn't remove that enrolment.");
    }
  };

  const copyLink = async (enrolment) => {
    const url = `${publicEventUrl(program.eventId)}?ref=${encodeURIComponent(enrolment.refSlug)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(program.status === "active" ? "Link copied." : "Link copied. It counts once the program is active.");
    } catch {
      toast.message("Copy this link", { description: url, duration: 20000 });
    }
  };

  const rules = program.rules || {};
  const excluded = Array.isArray(rules.excludedTicketTypes) ? rules.excludedTicketTypes : [];
  const setRule = (key, value) =>
    patchProgram({ rules: { ...rules, [key]: value } });
  const tickets = event?.tickets || [];
  const leftOut = (t) => excluded.includes(ticketKey(t)) || excluded.includes(t.name);
  const setEarns = (t, earns) => {
    const others = excluded.filter((x) => x !== t.name && x !== ticketKey(t));
    setRule("excludedTicketTypes", earns ? others : [...others, ticketKey(t)]);
  };

  const zone = safeZone(event?.timezone);
  const setDates = (patch) => {
    const next = { startsAt: program.startsAt, endsAt: program.endsAt, ...patch };
    if (next.startsAt && next.endsAt && new Date(next.endsAt) <= new Date(next.startsAt)) return flagField("startsAt" in patch ? "Starts" : "Ends", "The end has to come after the start.");
    return patchProgram(patch);
  };
  const [now] = useState(() => Date.now());
  const phase = programPhase(program, now);

  return (
    <SecondaryScreenWrapper>
      <EditorHeader
        back={{ label: "Back", onClick: onBack }}
        title={program.name}
        meta={
          event
            ? `For ${event.name}.${program.status !== "active" ? " Links and codes don't earn until you set it to Active." : phase === "over" ? " Its end date has passed, so links and codes don't earn any more." : phase === "waiting" ?" Links and codes start earning on its start date." : ""}`
            : "Affiliate program."
        }
        actions={
          <Select
            value={program.status}
            onValueChange={(status) => patchProgram({ status })}
          >
            <SelectTrigger aria-label="Status" className="h-9 w-[140px] border-border bg-surface-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-border bg-surface-subtle">
              {STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      {loading ? (
        <LoadingArea />
      ) : (
        <div className="space-y-6">
          <SectionCard
            title="Commission"
            description="What the rate is worked out from, and how much you'll pay at most."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Base">
                <Select
                  value={program.commissionBase}
                  onValueChange={(v) => patchProgram({ commissionBase: v })}
                >
                  <SelectTrigger className="border-border bg-surface-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-border bg-surface-subtle">
                    {COMMISSION_BASE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Applied">
                <Select
                  value={program.discountHandling}
                  onValueChange={(v) => patchProgram({ discountHandling: v })}
                >
                  <SelectTrigger className="border-border bg-surface-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-border bg-surface-subtle">
                    {DISCOUNT_HANDLING_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Remember a visit for (days)"
                hint="A buyer who comes back within this time still counts. Safari forgets after 7 days."
              >
                <NumberField min={1} max={365} empty={30} value={program.attributionWindowDays} onSave={(v) => patchProgram({ attributionWindowDays: v })} />
              </Field>
              <Field
                label={`Budget for the program (${code.toUpperCase()})`}
                hint="Once commission reaches it, the program pauses itself. Leave empty for no limit."
              >
                <NumberField value={program.budgetCap} onSave={(v) => patchProgram({ budgetCap: v })} placeholder="No limit" />
              </Field>
              <Field
                label={`Most one affiliate can earn (${code.toUpperCase()})`}
                hint="Leave empty for no limit."
              >
                <NumberField value={program.affiliateCap} onSave={(v) => patchProgram({ affiliateCap: v })} placeholder="No limit" />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title="When it runs"
            description={`Orders booked outside these dates earn nothing. Times are on the event's clock (${zone.replace(/_/g, " ")}).`}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts" hint="Leave empty to start as soon as the program is active.">
                <MomentField value={program.startsAt} zone={zone} onSave={(startsAt) => setDates({ startsAt })} />
              </Field>
              <Field label="Ends" hint="Leave empty to keep it running until you pause it.">
                <MomentField value={program.endsAt} zone={zone} onSave={(endsAt) => setDates({ endsAt })} />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title="Tiers"
            description="A tier is a rate. Give each affiliate one, or let their recent orders decide."
            action={
              <Button variant="ghost" onClick={handleAddTier}>
                <Plus className="mr-2 h-4 w-4" />
                Add tier
              </Button>
            }
          >
            {tiers.length === 0 ? (
              <EmptyState
                icon={BadgeDollarSign}
                title="No tiers yet"
                description="Add at least one. An affiliate without a tier earns nothing."
              />
            ) : (
              <div className="space-y-3">
                {tiers.map((tier) => (
                  <div
                    key={tier.id}
                    className="grid items-end gap-3 rounded-lg border border-border bg-surface-card p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"
                  >
                    <Field label="Name">
                      <Input
                        value={tier.name}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((t) =>
                              t.id === tier.id ? { ...t, name: e.target.value } : t,
                            ),
                          )
                        }
                        onBlur={(e) => handleTierChange(tier, { name: e.target.value })}
                      />
                    </Field>
                    <Field label="Model">
                      <Select
                        value={tier.rateModel}
                        onValueChange={(v) => handleTierChange(tier, { rateModel: v })}
                      >
                        <SelectTrigger className="border-border bg-surface-subtle">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="border-border bg-surface-subtle">
                          {RATE_MODEL_OPTIONS.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Rate">
                      <Input
                        type="number"
                        min={0}
                        value={tier.rateValue}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((t) =>
                              t.id === tier.id
                                ? { ...t, rateValue: e.target.value }
                                : t,
                            ),
                          )
                        }
                        onBlur={(e) =>
                          handleTierChange(tier, { rateValue: e.target.value })
                        }
                      />
                    </Field>
                    <Field
                      label="Orders to reach"
                      hint={program.autoTiers ? undefined : "Automatic tiers are off"}
                    >
                      <Input
                        type="number"
                        min={0}
                        disabled={!program.autoTiers}
                        value={tier.thresholdSales}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((t) =>
                              t.id === tier.id
                                ? { ...t, thresholdSales: e.target.value }
                                : t,
                            ),
                          )
                        }
                        onBlur={(e) =>
                          handleTierChange(tier, { thresholdSales: e.target.value })
                        }
                      />
                    </Field>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${tier.name}`}
                      className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                      onClick={() => handleTierDelete(tier)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    {tickets.length ? (
                      <TicketRates tier={tier} tickets={tickets} code={code} leftOut={leftOut} onSave={(ticketTypeRates) => handleTierChange(tier, { ticketTypeRates })} />
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Affiliates on this event"
            description="Each has their own link, and a discount code if you give them one."
            action={
              <Button variant="ghost" onClick={() => setEnrolOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add affiliate
              </Button>
            }
          >
            {enrolments.length === 0 ? (
              <EmptyState
                icon={BadgeDollarSign}
                title="Nobody yet"
                description="Add an affiliate to get their link for this event."
              />
            ) : (
              <div className="space-y-2">
                {enrolments.map((enrolment) => (
                  <div
                    key={enrolment.id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface-card p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {enrolment.affiliate?.name || "Affiliate"}
                        {enrolment.affiliate?.status === "suspended" ? <span className="font-normal text-text-tertiary"> (paused, not earning)</span> : null}
                      </p>
                      <p className="text-xs tabular-nums text-text-secondary">{linkSummary(figures[enrolment.id])}</p>
                      {enrolment.code && !accepted.includes(enrolment.code) ? <p className="text-xs text-text-secondary">No ticket of this event accepts the code {enrolment.code}, so buyers can&apos;t use it.</p> : null}
                    </div>
                    <Select value={enrolment.code || NO_CODE} onValueChange={(v) => handleEnrolmentChange(enrolment, { code: v === NO_CODE ? null : v })}>
                      <SelectTrigger aria-label="Discount code" className="h-8 w-[140px] border-border bg-surface-subtle text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent className="border-border bg-surface-subtle">
                        <SelectItem value={NO_CODE}>No code</SelectItem>
                        {[...new Set([...accepted, ...(enrolment.code ? [enrolment.code] : [])])].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Select
                      value={program.autoTiers && !enrolment.tierLocked ? AUTO : enrolment.tierId || ""}
                      onValueChange={(v) => handleEnrolmentChange(enrolment, v === AUTO ? { tierLocked: false } : { tierId: v, tierLocked: Boolean(program.autoTiers) }).then(() => v === AUTO && reloadTiers())}
                    >
                      <SelectTrigger aria-label="Commission tier" className="h-8 w-[160px] border-border bg-surface-subtle text-xs">
                        <SelectValue placeholder="No tier" />
                      </SelectTrigger>
                      <SelectContent className="border-border bg-surface-subtle">
                        {program.autoTiers ? <SelectItem value={AUTO}>Automatic{enrolment.tierLocked ? "" : `: ${tiers.find((t) => t.id === enrolment.tierId)?.name || "no tier yet"}`}</SelectItem> : null}
                        {tiers.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name} · {formatRate(t.rateModel, t.rateValue, code)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Copy tracked link"
                      onClick={() => copyLink(enrolment)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove from program"
                      className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                      onClick={() => handleEnrolmentRemove(enrolment)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Rules"
            description="Checked on the server when an order is booked."
          >
            <SettingsList>
              <SettingRow
                title="Automatic tiers"
                description="Affiliates move to the highest tier their recent orders reach, up or down. Each guest in a group booking counts as one order."
                checked={program.autoTiers}
                onCheckedChange={(v) => patchProgram({ autoTiers: v })}
              />
              {program.autoTiers ? (
                <SettingRow title="Count orders from the last (days)" description="Older orders stop counting towards a tier." control={<NumberField aria-label="Days that count towards a tier" className="w-28" min={1} max={730} empty={90} value={program.autoTierWindowDays} onSave={(v) => patchProgram({ autoTierWindowDays: v })} />} />
              ) : null}
              <SettingRow
                title="Stop on the day of the event"
                description="Orders on the day of the event and after earn nothing."
                checked={program.stopAtEventStart}
                onCheckedChange={(v) => patchProgram({ stopAtEventStart: v })}
              />
              <SettingRow
                title="Leave out free tickets"
                description="Free tickets earn nothing, even at a flat rate per ticket."
                checked={Boolean(rules.excludeFreeTickets)}
                onCheckedChange={(v) => setRule("excludeFreeTickets", v)}
              />
              <SettingRow
                title="Leave out discounted orders"
                description="Orders with any discount earn nothing. That includes orders made with an affiliate's own discount code."
                checked={Boolean(rules.excludeDiscountedOrders)}
                onCheckedChange={(v) => setRule("excludeDiscountedOrders", v)}
              />
              <SettingRow
                title="Minimum order value"
                description="Orders below this total earn nothing. In a group booking each guest's own share is compared with it, not the whole booking."
                control={
                  <NumberField aria-label="Minimum order value" className="w-28" value={rules.minOrderValue} onSave={(v) => setRule("minOrderValue", v)} placeholder="0" />
                }
              />
            </SettingsList>
            {tickets.length > 1 ? (
              <div className="mt-4 space-y-2">
                <p className="text-sm font-medium text-foreground">Tickets that earn commission</p>
                <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
                  {tickets.map((t) => (
                    <li key={ticketKey(t)}>
                      <label htmlFor={`earns-${ticketKey(t)}`} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm text-foreground">
                        <Checkbox id={`earns-${ticketKey(t)}`} checked={!leftOut(t)} onCheckedChange={(v) => setEarns(t, v === true)} />
                        {t.name}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard title="Delete" description="Links and codes for this event stop earning. Commission already earned stays under Commissions.">
            <Button
              variant="ghost"
              className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
              onClick={async () => {
                if (!(await confirm({ title: `Delete ${program.name}?`, description: "Its links and codes stop earning. Commission already earned stays.", action: "Delete", destructive: true }))) return;
                const ok = await softDeleteProgram(program.id);
                if (ok) {
                  toast.success("Program deleted");
                  onDeleted(program.id);
                } else {
                  toast.error("Couldn't delete that program.");
                }
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete this program
            </Button>
          </SectionCard>
        </div>
      )}

      <Dialog open={enrolOpen} onOpenChange={setEnrolOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add an affiliate</DialogTitle>
            <DialogDescription>
              They get their own link for this event. Orders made with their
              discount code count too.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <Field label="Affiliate">
              <Select
                value={enrolDraft.affiliateId}
                onValueChange={(v) =>
                  setEnrolDraft((d) => ({ ...d, affiliateId: v }))
                }
              >
                <SelectTrigger className="border-border bg-surface-card">
                  <SelectValue placeholder="Choose an affiliate" />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  {affiliates.filter((a) => !enrolments.some((e) => e.affiliateId === a.id)).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} · {a.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Tier">
              <Select
                value={enrolDraft.tierId}
                onValueChange={(v) => setEnrolDraft((d) => ({ ...d, tierId: v }))}
              >
                <SelectTrigger className="border-border bg-surface-card">
                  <SelectValue placeholder={program.autoTiers ? "Automatic" : "First tier"} />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  {tiers.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} · {formatRate(t.rateModel, t.rateValue, code)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Discount code" hint={accepted.length ? "Optional" : "None of this event's tickets accept a discount code yet. Add one under Tickets, then switch it on for a ticket."}>
              <Select value={enrolDraft.code || NO_CODE} disabled={!accepted.length} onValueChange={(v) => setEnrolDraft((d) => ({ ...d, code: v === NO_CODE ? "" : v }))}>
                <SelectTrigger className="border-border bg-surface-card"><SelectValue /></SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  <SelectItem value={NO_CODE}>No code</SelectItem>
                  {accepted.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setEnrolOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={handleEnrol}
            >
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </SecondaryScreenWrapper>
  );
}

// --- Programs list -----------------------------------------------------------

export function ProgramsScreen() {
  const { projectId } = useProject();
  const { recordId, openRecord, closeRecord } = useWorkspaceUrl();
  const base = useProjectCurrency();
  const { getConfig } = useAddons();
  const { confirm, dialog } = useConfirm();
  const [programs, setPrograms] = useState([]);
  const [events, setEvents] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({ eventId: "", templateId: "", name: "" });
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    Promise.all([
      listPrograms(projectId),
      listEvents(projectId),
      listTemplates(projectId),
    ]).then(([p, e, t]) => {
      if (!alive) return;
      setPrograms(p ?? []);
      setEvents(e ?? []);
      setTemplates(t ?? []);
      setLoadFailed(!p || !e);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const currencyOf = (id) => String(events.find((e) => e.id === id)?.payments?.currency || base).toLowerCase();
  const eventName = (id) => events.find((e) => e.id === id)?.name || "Unknown event";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return programs.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        eventName(p.eventId).toLowerCase().includes(q)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programs, events, search, statusFilter]);

  const stats = useMemo(() => {
    const active = programs.filter((p) => p.status === "active").length;
    const budget = moneyTotals(programs.filter((p) => p.budgetCap).map((p) => ({ currency: String(events.find((e) => e.id === p.eventId)?.payments?.currency || base).toLowerCase(), amount: p.budgetCap })), (p) => p.amount);
    return [
      { label: "Programs", value: String(programs.length) },
      { label: "Active", value: String(active) },
      { label: "Events without one", value: String(Math.max(events.length - programs.length, 0)) },
      { label: "Budgets", value: budget },
    ];
  }, [programs, events, base]);

  const open = useMemo(
    () => programs.find((p) => p.id === recordId) || null,
    [programs, recordId],
  );

  const handleCreate = async () => {
    if (!draft.eventId) return flagField("Event", "Pick the event this program runs for.");
    if (programs.some((p) => p.eventId === draft.eventId)) {
      return toast.error("That event already has a program.");
    }
    const template = templates.find((t) => t.id === draft.templateId) || null;
    const name = draft.name.trim() || `${eventName(draft.eventId)} affiliates`;

    const saved = getConfig("affiliates") || {};
    const defaults = { attributionWindowDays: saved.attributionWindowDays || 30, commissionBase: saved.commissionBase || "tickets", discountHandling: saved.discountHandling || "post" };
    const created = template
      ? await createProgramFromTemplate(projectId, draft.eventId, template, { ...defaults, name })
      : await createProgram(projectId, { ...defaults, eventId: draft.eventId, name, status: "draft" });

    if (created) {
      setPrograms((prev) => [created, ...prev]);
      setDraft({ eventId: "", templateId: "", name: "" });
      setCreateOpen(false);
      toast.success("Program created");
      openRecord(created.id);
    } else {
      toast.error("Couldn't create that program.");
    }
  };

  if (open) {
    return (
      <ProgramDetail
        program={open}
        events={events}
        onBack={closeRecord}
        onChange={(next) =>
          setPrograms((prev) => prev.map((p) => (p.id === next.id ? next : p)))
        }
        onDeleted={(id) => {
          setPrograms((prev) => prev.filter((p) => p.id !== id));
          closeRecord();
        }}
      />
    );
  }

  const createButton = (
    <Button
      className="bg-primary text-primary-foreground hover:bg-primary/90"
      onClick={() => setCreateOpen(true)}
    >
      <Plus className="mr-2 h-4 w-4" />
      New program
    </Button>
  );

  const columns = [
    {
      key: "name",
      header: "Program",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{row.name}</p>
          <p className="truncate text-xs text-text-secondary">
            {eventName(row.eventId)}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => {
        const phase = row.status === "active" ? programPhase(row, now) : "";
        const at = phase === "over" ? row.endsAt : row.startsAt;
        return (
          <div className="space-y-1">
            <StatusPill status={row.status} map={PROGRAM_STATUS_MAP} />
            {phase ? <p className="text-xs text-text-secondary">{phase === "over" ? "Ended" : "Starts"} {fmtDayOf(at, events.find((e) => e.id === row.eventId)?.timezone)}</p> : null}
          </div>
        );
      },
    },
    {
      key: "base",
      header: "Base",
      render: (row) => (
        <span className="text-text-secondary">
          {row.commissionBase === "tickets_addons" ? "Tickets + add-ons" : "Tickets"} ·{" "}
          {row.discountHandling === "post" ? "after discounts" : "before discounts"}
        </span>
      ),
    },
    {
      key: "window",
      header: "Remembers a visit",
      align: "right",
      render: (row) => (
        <span className="tabular-nums text-text-secondary">
          {row.attributionWindowDays} days
        </span>
      ),
    },
    {
      key: "budget",
      header: "Budget",
      align: "right",
      render: (row) => (
        <span className="tabular-nums text-foreground">
          {row.budgetCap === null ? "No limit" : money(row.budgetCap, currencyOf(row.eventId))}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (row) => (
        <ActionMenu
          label={`Actions for ${row.name}`}
          items={[
            { label: "Open program", onSelect: () => openRecord(row.id) },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: async () => {
                if (!(await confirm({ title: `Delete ${row.name}?`, description: "Its links and codes stop earning. Commission already earned stays.", action: "Delete", destructive: true }))) return;
                const snapshot = programs;
                setPrograms((prev) => prev.filter((p) => p.id !== row.id));
                const ok = await softDeleteProgram(row.id);
                if (ok) toast.success("Program deleted");
                else {
                  setPrograms(snapshot);
                  toast.error("Couldn't delete that program.");
                }
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Programs"
        description="What affiliates earn at each event, and who takes part."
        actions={createButton}
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <FilterDropdown
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={PROGRAM_STATUS_FILTER_OPTIONS}
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search programs"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your programs" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(row) => row.id}
          onRowClick={(row) => openRecord(row.id)}
          empty={
            programs.length === 0 ? (
              <EmptyState
                icon={BadgeDollarSign}
                title="No programs yet"
                description="Make one for an event to start paying affiliates for the tickets they sell."
                action={createButton}
              />
            ) : (
              <EmptyState
                icon={BadgeDollarSign}
                title="No matching programs"
                description="No program matches the current search and filter."
                action={
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            )
          }
        />
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New affiliate program</DialogTitle>
            <DialogDescription>
              Each event has one program. It starts as a draft, so nothing earns
              until you set it to Active.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <Field label="Event">
              <Select
                value={draft.eventId}
                onValueChange={(v) => setDraft((d) => ({ ...d, eventId: v }))}
              >
                <SelectTrigger className="border-border bg-surface-card">
                  <SelectValue placeholder="Choose an event" />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  {events
                    .filter((e) => !programs.some((p) => p.eventId === e.id))
                    .map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Start from a template" hint="Optional.">
              <Select
                value={draft.templateId}
                onValueChange={(v) => setDraft((d) => ({ ...d, templateId: v }))}
              >
                <SelectTrigger className="border-border bg-surface-card">
                  <SelectValue placeholder="Start from scratch" />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Program name" hint="Defaults to the event's name.">
              <Input
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder={
                  draft.eventId ? `${eventName(draft.eventId)} affiliates` : ""
                }
              />
            </Field>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={handleCreate}
            >
              Create program
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </MainScreenWrapper>
  );
}

export default ProgramsScreen;
