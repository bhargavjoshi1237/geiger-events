"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Contact, Download, Merge, Pencil, ShieldBan, ShieldCheck, Trash2, Upload, UserPlus } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { ListPagination, usePagination } from "@/components/internal/shared/pagination";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { listRegistrations } from "@/lib/supabase/registrations";
import {
  listContacts,
  createContact,
  updateContact,
  softDeleteContact,
} from "@/lib/supabase/contacts";
import { listSegments, updateSegment } from "@/lib/supabase/segments";
import { getUser } from "@/lib/supabase/user";
import { putBack, settle } from "@/lib/settle";
import { downloadCsv } from "@/components/internal/screens/registrations/csv";
import {
  BLOCK_FILTER_OPTIONS,
  CONTACT_STATUS_MAP,
  CONTACT_STATUS_VALUES,
  CONSENT_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
  formatDateTime,
  initials,
} from "./constants";
import { ContactDrawer } from "./contact_drawer";
import { GuestImportScreen } from "./guest_import";
import { DedupeMergeScreen } from "./dedupe_merge";

import { LogoLoading } from "@geiger/ui";
const EMPTY_DRAFT = {
  name: "",
  email: "",
  phone: "",
  company: "",
  status: "Active",
  tags: "",
};

export function ContactBookScreen() {
  const [contacts, setContacts] = useState([]);
  const [events, setEvents] = useState([]);
  const [regs, setRegs] = useState([]);
  const [segments, setSegments] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [consentFilter, setConsentFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [blockFilter, setBlockFilter] = useState("all");
  const [openId, setOpenId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [blockEmailOpen, setBlockEmailOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [userId, setUserId] = useState(null);
  const [view, setView] = useState("list");
  const { projectId } = useProject();

  const reloadContacts = useCallback(() => {
    listContacts(projectId).then((cs) => setContacts(cs ?? []));
  }, [projectId]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listContacts(projectId),
      listEvents(projectId),
      listRegistrations(projectId),
      listSegments(projectId),
    ]).then(([cs, evs, rs, sg]) => {
      if (!alive) return;
      setContacts(cs ?? []);
      setEvents(evs ?? []);
      setRegs(rs ?? []);
      setSegments(sg ?? []);
      setLoadFailed(Boolean(projectId) && !cs);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const regsByEmail = useMemo(() => {
    const m = new Map();
    for (const r of regs) {
      const key = String(r.email || "").toLowerCase();
      if (!key) continue;
      (m.get(key) || m.set(key, []).get(key)).push(r);
    }
    return m;
  }, [regs]);

  const eventNames = useMemo(() => {
    const m = {};
    for (const e of events) m[e.id] = e;
    return m;
  }, [events]);

  const tagOptions = useMemo(() => {
    const set = new Set();
    for (const c of contacts) for (const t of c.tags || []) set.add(t);
    return [
      { value: "all", label: "All tags" },
      ...Array.from(set)
        .sort()
        .map((t) => ({ value: t, label: t })),
    ];
  }, [contacts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (consentFilter === "email" && !c.consentEmail) return false;
      if (consentFilter === "sms" && !c.consentSms) return false;
      if (consentFilter === "none" && (c.consentEmail || c.consentSms)) return false;
      if (tagFilter !== "all" && !(c.tags || []).includes(tagFilter)) return false;
      if (blockFilter === "blocked" && !c.blocked) return false;
      if (blockFilter === "active" && c.blocked) return false;
      if (q) {
        const hay = `${c.name} ${c.email} ${c.company}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [contacts, search, statusFilter, consentFilter, tagFilter, blockFilter]);

  const pager = usePagination(filtered, { resetKey: [search, statusFilter, consentFilter, tagFilter, blockFilter].join("|") });

  const stats = useMemo(() => {
    const total = contacts.length;
    const active = contacts.filter((c) => c.status === "Active").length;
    const vip = contacts.filter((c) => c.status === "VIP").length;
    const consented = contacts.filter((c) => c.consentEmail).length;
    const pct = total ? Math.round((consented / total) * 100) : 0;
    return [
      { label: "Contacts", value: total.toLocaleString("en-US"), footer: "Across all events" },
      { label: "Active", value: active.toLocaleString("en-US"), footer: "Currently engaged" },
      { label: "VIP", value: vip.toLocaleString("en-US"), footer: "Priority guests" },
      {
        label: "Email consent",
        value: consented.toLocaleString("en-US"),
        footer: `Opted in to marketing email · ${pct}%`,
      },
    ];
  }, [contacts]);

  const filtersActive =
    statusFilter !== "all" ||
    consentFilter !== "all" ||
    tagFilter !== "all" ||
    blockFilter !== "all" ||
    Boolean(search.trim());

  const clearFilters = () => {
    setStatusFilter("all");
    setConsentFilter("all");
    setTagFilter("all");
    setBlockFilter("all");
    setSearch("");
  };

  const handleCreate = (draft) => {
    const tags = String(draft.tags || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const contact = {
      id: crypto.randomUUID(),
      projectId,
      name: draft.name.trim(),
      email: (draft.email || "").trim(),
      phone: (draft.phone || "").trim(),
      company: (draft.company || "").trim(),
      title: "",
      location: "",
      status: draft.status || "Active",
      tags,
      consentEmail: false,
      consentSms: false,
      blocked: false,
      blockedReason: "",
      notes: [],
      metadata: {},
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    setContacts((prev) => [contact, ...prev]);
    settle(createContact(contact), {
      success: `Added ${contact.name}.`,
      error: `Couldn't add ${contact.name}. Try again.`,
      undo: () => setContacts((prev) => prev.filter((c) => c.id !== contact.id)),
      onSaved: (saved) => setContacts((prev) => prev.map((c) => (c.id === saved.id ? saved : c))),
    });
  };

  const handlePatch = (id, patch, success) => {
    if (!patch || Object.keys(patch).length === 0) return;
    const before = contacts.find((c) => c.id === id);
    setContacts((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        if (patch.metadata) {
          next.notes = Array.isArray(patch.metadata.notes)
            ? patch.metadata.notes
            : [];
        }
        return next;
      }),
    );
    return settle(updateContact(id, patch), {
      success,
      error: "Couldn't save the change. The last saved version is back.",
      undo: () => setContacts((prev) => prev.map((c) => (c.id === id ? before : c))),
      onSaved: (saved) => setContacts((prev) => prev.map((c) => (c.id === saved.id ? saved : c))),
    });
  };

  const handleDelete = (contact) => {
    const index = contacts.findIndex((c) => c.id === contact.id);
    setContacts((prev) => prev.filter((c) => c.id !== contact.id));
    setOpenId((id) => (id === contact.id ? null : id));
    settle(softDeleteContact(contact.id), {
      success: `Removed ${contact.name || "contact"}.`,
      error: `Couldn't remove ${contact.name || "the contact"}. Try again.`,
      undo: () => setContacts((prev) => putBack(prev, contact, index)),
    });
  };

  const handleToggleSegment = (contactId, segmentId) => {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return;
    const has = (seg.manualIds || []).includes(contactId);
    const manualIds = has
      ? seg.manualIds.filter((x) => x !== contactId)
      : [...(seg.manualIds || []), contactId];
    setSegments((prev) =>
      prev.map((s) => (s.id === segmentId ? { ...s, manualIds } : s)),
    );
    settle(updateSegment(segmentId, { manualIds }), {
      success: has ? `Removed from ${seg.name}.` : `Added to ${seg.name}.`,
      error: `Couldn't update ${seg.name}. Try again.`,
      undo: () => setSegments((prev) => prev.map((s) => (s.id === segmentId ? seg : s))),
    });
  };

  const handleExport = () => {
    if (!filtered.length) {
      toast.error("No contacts to export.");
      return;
    }
    downloadCsv(
      [
        { header: "Name", value: (c) => c.name },
        { header: "Email", value: (c) => c.email },
        { header: "Phone", value: (c) => c.phone },
        { header: "Company", value: (c) => c.company },
        { header: "Status", value: (c) => c.status },
        { header: "Tags", value: (c) => (c.tags || []).join("; ") },
        { header: "Email consent", value: (c) => (c.consentEmail ? "Yes" : "No") },
        { header: "SMS consent", value: (c) => (c.consentSms ? "Yes" : "No") },
        { header: "Added", value: (c) => formatDateTime(c.createdAt) },
      ],
      filtered,
      "contacts.csv",
    );
    toast.success(`Exported ${filtered.length} contacts.`);
  };

  const handleBlockEmail = async ({ email, reason }) => {
    const trimmed = email.trim().toLowerCase();
    const existing = contacts.find((c) => c.email.toLowerCase() === trimmed);
    if (existing) {
      if (existing.blocked) {
        toast.message("That contact is already blocked.");
        return;
      }
      await handlePatch(
        existing.id,
        { blocked: true, blockedReason: reason },
        `Blocked ${existing.name || existing.email}.`,
      );
      return;
    }
    const contact = {
      id: crypto.randomUUID(),
      projectId,
      name: "",
      email: email.trim(),
      phone: "",
      company: "",
      title: "",
      location: "",
      status: "Archived",
      tags: [],
      consentEmail: false,
      consentSms: false,
      blocked: true,
      blockedReason: reason,
      notes: [],
      metadata: {},
      createdBy: userId,
      createdAt: new Date().toISOString(),
    };
    setContacts((prev) => [contact, ...prev]);
    await settle(createContact(contact), {
      success: `Blocked ${contact.email}.`,
      error: `Couldn't block ${contact.email}. Try again.`,
      undo: () => setContacts((prev) => prev.filter((c) => c.id !== contact.id)),
      onSaved: (saved) => setContacts((prev) => prev.map((c) => (c.id === saved.id ? saved : c))),
    });
  };

  const openContact = contacts.find((c) => c.id === openId) || null;
  const attendedEvents = useMemo(() => {
    if (!openContact) return [];
    const list = regsByEmail.get(String(openContact.email || "").toLowerCase()) || [];
    return list.map((r) => ({
      id: r.eventId,
      registrationId: r.id,
      name: eventNames[r.eventId]?.name || "Event",
      date: eventNames[r.eventId]?.date || "",
      status: r.status,
    }));
  }, [openContact, regsByEmail, eventNames]);

  const columns = [
    {
      key: "contact",
      header: "Contact",
      render: (c) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-xs font-semibold text-foreground">
            {initials(c.name, c.email) || "?"}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">
              {c.name || "Unnamed"}
            </p>
            <p className="truncate text-xs text-text-secondary">
              {c.email || "No email"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "company",
      header: "Company",
      render: (c) => (
        <span className="text-sm text-text-secondary">{c.company || "—"}</span>
      ),
    },
    {
      key: "tags",
      header: "Tags",
      render: (c) =>
        (c.tags || []).length ? (
          <div className="flex flex-wrap gap-1">
            {c.tags.slice(0, 3).map((t) => (
              <Badge key={t} variant="neutral">
                {t}
              </Badge>
            ))}
            {c.tags.length > 3 ? (
              <span className="text-xs text-text-tertiary">
                +{c.tags.length - 3}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-text-tertiary">—</span>
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (c) => (
        <div className="flex items-center gap-2">
          <StatusPill status={c.status} map={CONTACT_STATUS_MAP} />
          {regsByEmail.has(String(c.email || "").toLowerCase()) ? (
            <Badge variant="info">Attending</Badge>
          ) : null}
          {c.blocked ? <Badge variant="outline">Blocked</Badge> : null}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (c) => (
        <ActionMenu
          label="Contact actions"
          items={[
            { icon: Pencil, label: "Open", onSelect: () => setOpenId(c.id) },
            {
              icon: c.blocked ? ShieldCheck : ShieldBan,
              label: c.blocked ? "Unblock" : "Block",
              onSelect: () => handlePatch(c.id, { blocked: !c.blocked }),
            },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: () => setDeleteTarget(c),
            },
          ]}
        />
      ),
    },
  ];

  if (view === "import") {
    return (
      <GuestImportScreen
        onBack={() => {
          setView("list");
          reloadContacts();
        }}
        onImported={reloadContacts}
      />
    );
  }
  if (view === "dedupe") {
    return (
      <DedupeMergeScreen
        onBack={() => {
          setView("list");
          reloadContacts();
        }}
      />
    );
  }

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Contact Book"
        description="Every person across your events: one CRM record each, with tags, notes, consent, and history."
        actions={
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                >
                  Actions <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="border-border bg-surface-subtle text-foreground"
              >
                <DropdownMenuItem
                  className="focus:bg-surface-hover"
                  onClick={() => setView("import")}
                >
                  <Upload className="h-4 w-4" /> Import CSV
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="focus:bg-surface-hover"
                  onClick={() => setView("dedupe")}
                >
                  <Merge className="h-4 w-4" /> Find Duplicates
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="focus:bg-surface-hover"
                  onClick={() => setBlockEmailOpen(true)}
                >
                  <ShieldBan className="h-4 w-4" /> Block An Email
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-border" />
                <DropdownMenuItem
                  className="focus:bg-surface-hover"
                  onClick={handleExport}
                >
                  <Download className="h-4 w-4" /> Export CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => setCreateOpen(true)}
            >
              <UserPlus className="h-4 w-4" /> Add Contact
            </Button>
          </div>
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={STATUS_FILTER_OPTIONS}
          />
          <FilterDropdown
            value={consentFilter}
            onValueChange={setConsentFilter}
            options={CONSENT_FILTER_OPTIONS}
          />
          <FilterDropdown
            value={tagFilter}
            onValueChange={setTagFilter}
            options={tagOptions}
          />
          <FilterDropdown
            value={blockFilter}
            onValueChange={setBlockFilter}
            options={BLOCK_FILTER_OPTIONS}
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search name, email, company…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your contacts" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading contacts" />
        </div>
      ) : (
        <>
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(c) => c.id}
            onRowClick={(c) => setOpenId(c.id)}
            empty={
              <EmptyState
                icon={Contact}
                title={
                  filtersActive ? "No contacts match your filters" : "No contacts yet"
                }
                description={
                  filtersActive
                    ? "Try adjusting or clearing your filters."
                    : "Add people by hand or import a CSV. Everyone who registers or buys a ticket is added for you."
                }
                action={
                  filtersActive ? (
                    <Button
                      variant="outline"
                      className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                      onClick={clearFilters}
                    >
                      Clear Filters
                    </Button>
                  ) : (
                    <Button
                      className="bg-primary text-primary-foreground hover:bg-primary/90"
                      onClick={() => setCreateOpen(true)}
                    >
                      <UserPlus className="h-4 w-4" /> Add Contact
                    </Button>
                  )
                }
              />
            }
          />
          {filtered.length ? <ListPagination {...pager} itemLabel="contacts" /> : null}
        </>
      )}

      <CreateContactDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={handleCreate}
      />

      <BlockEmailDialog
        open={blockEmailOpen}
        onOpenChange={setBlockEmailOpen}
        onBlock={handleBlockEmail}
      />

      <ContactDrawer
        contact={openContact}
        projectId={projectId}
        userId={userId}
        attendedEvents={attendedEvents}
        nameOfEvent={(id) => eventNames[id]?.name || ""}
        segments={segments}
        onPatch={handlePatch}
        onDelete={(c) => setDeleteTarget(c)}
        onToggleSegment={handleToggleSegment}
        onClose={() => setOpenId(null)}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete contact</DialogTitle>
            <DialogDescription>
              Remove{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name || "this contact"}
              </span>{" "}
              from the contact book? This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                handleDelete(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

function CreateContactDialog({ open, onOpenChange, onCreate }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = () => {
    if (!draft.name.trim()) {
      toast.error("Add the contact's name first.");
      return;
    }
    onCreate(draft);
    setDraft(EMPTY_DRAFT);
    onOpenChange(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submit();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-background">
        <form onSubmit={handleSubmit}>
        <DialogHeader>
          <DialogTitle>Add contact</DialogTitle>
          <DialogDescription>
            Create a contact-book record. You can add tags, notes, and consent
            after saving.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <Field label="Full name" htmlFor="contact-name">
            <Input
              id="contact-name"
              value={draft.name}
              onChange={(e) => set("name")(e.target.value)}
              placeholder="e.g. Jordan Lee"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Email">
              <Input
                type="email"
                value={draft.email}
                onChange={(e) => set("email")(e.target.value)}
                placeholder="jordan@example.com"
              />
            </Field>
            <Field label="Phone">
              <Input
                value={draft.phone}
                onChange={(e) => set("phone")(e.target.value)}
                placeholder="Optional"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Company">
              <Input
                value={draft.company}
                onChange={(e) => set("company")(e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <Field label="Status">
              <Select value={draft.status} onValueChange={set("status")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONTACT_STATUS_VALUES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field label="Tags" hint="Comma-separated, e.g. VIP, Speaker">
            <Input
              value={draft.tags}
              onChange={(e) => set("tags")(e.target.value)}
              placeholder="Optional"
            />
          </Field>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Add Contact
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BlockEmailDialog({ open, onOpenChange, onBlock }) {
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");

  const submit = () => {
    if (!email.trim()) {
      flagField("Email", "Enter an email to block.");
      return;
    }
    onBlock({ email, reason });
    setEmail("");
    setReason("");
    onOpenChange(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submit();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setEmail("");
          setReason("");
        }
      }}
    >
      <DialogContent className="max-w-md bg-background">
        <form onSubmit={handleSubmit}>
        <DialogHeader>
          <DialogTitle>Block An Email</DialogTitle>
          <DialogDescription>
            A blocked address can&apos;t RSVP, register or buy tickets for this project&apos;s events. Bookings
            it already has stay as they are.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Email" htmlFor="block-email">
            <Input
              id="block-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="person@example.com"
            />
          </Field>
          <Field label="Reason" hint="Optional, only visible to your team">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Chargeback fraud"
            />
          </Field>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="bg-red-500/90 text-white hover:bg-red-500"
          >
            <ShieldBan className="h-4 w-4" /> Block
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default ContactBookScreen;
