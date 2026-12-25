"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Contact, Download, Loader2, Plus, Trash2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  StatsBar,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { createLead, deleteLead, listLeadsByProject } from "@/lib/supabase/checkin";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import { formatDate } from "./constants";

import { LogoLoading } from "@geiger/ui";

const SOURCES = { scan: "Scanned", smart_badge: "Badge tap", form: "Expo page", manual: "Added by hand" };
const BLANK = { eventId: "", exhibitor: "", name: "", email: "", phone: "", company: "", title: "", notes: "" };
const FIELDS = [
  ["name", "Name", 200],
  ["exhibitor", "Sponsor or exhibitor", 200],
  ["email", "Email", 254],
  ["phone", "Phone", 40],
  ["company", "Company", 200],
  ["title", "Job title", 200],
];

function AddLeadDialog({ open, onOpenChange, events, projectId, onAdded }) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const eventId = form.eventId || events[0]?.id || "";

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error("Enter a name.");
    setSaving(true);
    const contact = Object.fromEntries(["email", "phone", "company", "title", "notes"].map((k) => [k, form[k].trim()]).filter(([, v]) => v));
    const lead = await createLead(projectId, { eventId, exhibitor: form.exhibitor.trim(), name: form.name.trim(), contact });
    setSaving(false);
    if (!lead) return toast.error("Couldn't save the lead. Try again.");
    onAdded(lead);
    setForm({ ...BLANK, eventId, exhibitor: form.exhibitor });
    toast.success("Lead added.");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a lead</DialogTitle>
          <DialogDescription>For a contact written down on paper or a business card. Only your team sees it, not the exhibitor.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <Field label="Event">
            <Select value={eventId} onValueChange={(v) => setForm((f) => ({ ...f, eventId: v }))}>
              <SelectTrigger className="w-full bg-surface-card"><SelectValue /></SelectTrigger>
              <SelectContent>
                {events.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map(([key, label, max]) => (
              <Field key={key} label={label}>
                <Input type={key === "email" ? "email" : "text"} value={form[key]} maxLength={max} onChange={set(key)} />
              </Field>
            ))}
          </div>
          <Field label="Notes"><Textarea rows={3} value={form.notes} maxLength={1000} onChange={set("notes")} /></Field>
          <DialogFooter>
            <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Add lead
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeadRetrievalScreen() {
  const { projectId } = useProject();
  const [events, setEvents] = useState([]);
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [eventFilter, setEventFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let alive = true;
    Promise.all([listEvents(projectId), listLeadsByProject(projectId)]).then(
      ([evts, lds]) => {
        if (!alive) return;
        setEvents(evts ?? []);
        setLeads(lds ?? []);
        setLoadFailed(Boolean(projectId) && !lds);
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const eventName = useMemo(() => {
    const m = {};
    for (const e of events) m[e.id] = e.name;
    return m;
  }, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (eventFilter !== "all" && l.eventId !== eventFilter) return false;
      if (!q) return true;
      return (
        l.attendeeName.toLowerCase().includes(q) ||
        l.exhibitor.toLowerCase().includes(q) ||
        (l.contact.company || "").toLowerCase().includes(q) ||
        (l.contact.email || "").toLowerCase().includes(q)
      );
    });
  }, [leads, eventFilter, search]);

  const stats = useMemo(() => {
    const exhibitors = new Set(leads.map((l) => l.exhibitor).filter(Boolean));
    return [
      { label: "Leads captured", value: leads.length.toLocaleString("en-US"), footer: "Across all events" },
      { label: "Exhibitors", value: String(exhibitors.size), footer: "Collecting leads" },
      { label: "Showing", value: filtered.length.toLocaleString("en-US"), footer: "In current view" },
    ];
  }, [leads, filtered]);

  const exportCsv = () => {
    if (!filtered.length) {
      toast.error("No leads to export.");
      return;
    }
    downloadCsv(
      [
        { header: "name", value: (l) => l.attendeeName },
        { header: "company", value: (l) => l.contact.company || "" },
        { header: "title", value: (l) => l.contact.title || "" },
        { header: "email", value: (l) => l.contact.email || "" },
        { header: "phone", value: (l) => l.contact.phone || "" },
        { header: "exhibitor", value: (l) => l.exhibitor || "" },
        { header: "event", value: (l) => eventName[l.eventId] || "" },
        { header: "notes", value: (l) => l.contact.notes || "" },
        { header: "exhibitor_note", value: (l) => l.note },
        { header: "source", value: (l) => SOURCES[l.source] || "" },
        { header: "captured_at", value: (l) => l.capturedAt || "" },
      ],
      filtered,
      "lead-retrieval.csv",
    );
    toast.success(`Exported ${filtered.length} leads.`);
  };

  const remove = async (lead) => {
    const ok = await confirm({ title: "Delete this lead?", description: `${lead.attendeeName || "This contact"} is also removed from the exhibitor's own list.`, action: "Delete" });
    if (!ok) return;
    if (!(await deleteLead(lead.id))) return toast.error("Couldn't delete the lead. Try again.");
    setLeads((list) => list.filter((l) => l.id !== lead.id));
  };

  const columns = [
    {
      key: "name",
      header: "Attendee",
      render: (l) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{l.attendeeName || "Unnamed"}</p>
          <p className="truncate text-xs text-text-secondary">{l.contact.email || "No email"}</p>
        </div>
      ),
    },
    { key: "company", header: "Company", render: (l) => l.contact.company || "—" },
    {
      key: "exhibitor",
      header: "Collected by",
      render: (l) => (
        <div className="min-w-0">
          <p className="truncate text-foreground">{l.exhibitor || "—"}</p>
          <p className="truncate text-xs text-text-secondary">{SOURCES[l.source] || ""}</p>
        </div>
      ),
    },
    { key: "event", header: "Event", render: (l) => eventName[l.eventId] || "—" },
    {
      key: "captured",
      header: "When",
      align: "right",
      render: (l) => <span className="text-xs text-text-secondary">{formatDate(l.capturedAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (l) => (
        <Button variant="ghost" size="icon" aria-label={`Delete ${l.attendeeName || "lead"}`} onClick={() => remove(l)}>
          <Trash2 className="h-4 w-4" />
        </Button>
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Lead Retrieval"
        description="Contacts your sponsors and exhibitors collected. Each of them scans badges and tickets from their own page: send it from Sponsors or Expo Booths."
        actions={
          <>
            <Button variant="outline" className="border-border bg-transparent" onClick={exportCsv}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={!events.length} onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add lead
            </Button>
          </>
        }
      />

      <StatsBar stats={stats} columns={3} />

      <Toolbar>
        <Select value={eventFilter} onValueChange={setEventFilter}>
          <SelectTrigger aria-label="Filter by event" className="h-9 w-full bg-surface-card sm:max-w-[220px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Events</SelectItem>
            {events.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search name, company, email…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your leads" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading leads" />
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(l) => l.id}
          empty={
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={Contact}
                title={leads.length ? "No leads match" : "No leads captured yet"}
                description={
                  leads.length
                    ? "Try a different filter or search."
                    : "Contacts appear here when a sponsor or exhibitor scans a guest from their own page, or a guest taps their badge at a stand."
                }
              />
            </div>
          }
        />
      )}
      <AddLeadDialog open={adding} onOpenChange={setAdding} events={events} projectId={projectId} onAdded={(lead) => setLeads((list) => [lead, ...list])} />
      {dialog}
    </MainScreenWrapper>
  );
}

export default LeadRetrievalScreen;
