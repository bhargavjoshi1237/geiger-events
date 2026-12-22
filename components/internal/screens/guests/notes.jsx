"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { StickyNote, Trash2, User2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  EmptyState,
  ScreenHeader,
  SearchInput,
  StatsBar,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@geiger/ui/sheet";
import { Button } from "@geiger/ui/button";
import { ActionMenu } from "@geiger/ui/action-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { listAllNotes, listContacts, updateContact } from "@/lib/supabase/contacts";
import { getUser } from "@/lib/supabase/user";
import { settle } from "@/lib/settle";
import { formatDate, formatDateTime, initials } from "./constants";
import { ContactDrawer } from "./contact_drawer";

import { LogoLoading } from "@geiger/ui";
const NOTE_SORT_OPTIONS = [
  { value: "recent", label: "Recently noted" },
  { value: "oldest", label: "Oldest first" },
  { value: "most", label: "Most notes" },
  { value: "name", label: "Name (A–Z)" },
];

export function NotesScreen() {
  const [notes, setNotes] = useState([]);
  const [contactsById, setContactsById] = useState({});
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("recent");
  const [openContact, setOpenContact] = useState(null);
  const [openPerson, setOpenPerson] = useState(null);
  const [deleteAllTarget, setDeleteAllTarget] = useState(null);
  const [userId, setUserId] = useState(null);
  const { projectId } = useProject();

  const load = () => listAllNotes(projectId).then((n) => setNotes(n ?? []));

  useEffect(() => {
    let alive = true;
    Promise.all([listAllNotes(projectId), listContacts(projectId)]).then(
      ([ns, cs]) => {
        if (!alive) return;
        setNotes(ns ?? []);
        const map = {};
        for (const c of cs ?? []) map[c.id] = c;
        setContactsById(map);
        setLoadFailed(Boolean(projectId) && !ns);
        setLoading(false);
      },
    );
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const people = useMemo(() => {
    const map = new Map();
    for (const n of notes) {
      let p = map.get(n.contactId);
      if (!p) {
        p = {
          contactId: n.contactId,
          contactName: n.contactName,
          contactEmail: n.contactEmail,
          notes: [],
          latestAt: "",
        };
        map.set(n.contactId, p);
      }
      p.notes.push(n);
      if (!p.latestAt || (n.createdAt && n.createdAt > p.latestAt))
        p.latestAt = n.createdAt || p.latestAt;
    }
    for (const p of map.values())
      p.notes.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return Array.from(map.values());
  }, [notes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? people.filter((p) => {
          const hay = `${p.contactName} ${p.contactEmail} ${p.notes
            .map((n) => n.body)
            .join(" ")}`.toLowerCase();
          return hay.includes(q);
        })
      : [...people];
    const byName = (a, b) =>
      (a.contactName || a.contactEmail || "").localeCompare(
        b.contactName || b.contactEmail || "",
      );
    list.sort((a, b) => {
      switch (sort) {
        case "oldest":
          return (a.latestAt || "").localeCompare(b.latestAt || "");
        case "most":
          return b.notes.length - a.notes.length || byName(a, b);
        case "name":
          return byName(a, b);
        case "recent":
        default:
          return (b.latestAt || "").localeCompare(a.latestAt || "");
      }
    });
    return list;
  }, [people, search, sort]);

  const stats = useMemo(() => {
    const people = new Set(notes.map((n) => n.contactId));
    const latest = notes.reduce(
      (max, n) => (n.createdAt && n.createdAt > max ? n.createdAt : max),
      "",
    );
    return [
      { label: "Notes", value: notes.length.toLocaleString("en-US") },
      { label: "Contacts with notes", value: people.size.toLocaleString("en-US") },
      { label: "Latest", value: latest ? formatDate(latest) : "—" },
    ];
  }, [notes]);

  const openForContact = (contactId) => {
    const c = contactsById[contactId];
    if (!c) {
      toast.message("This contact is no longer available.");
      return;
    }
    setOpenContact(c);
  };

  const handlePatch = (id, patch, success) => {
    const before = contactsById[id];
    setOpenContact((c) => (c && c.id === id ? { ...c, ...patch } : c));
    setContactsById((prev) =>
      prev[id] ? { ...prev, [id]: { ...prev[id], ...patch } } : prev,
    );
    return settle(updateContact(id, patch), {
      success,
      error: "Couldn't save the change. The last saved version is back.",
      undo: () => {
        if (!before) return;
        setOpenContact((c) => (c && c.id === id ? before : c));
        setContactsById((prev) => ({ ...prev, [id]: before }));
      },
      onSaved: () => load(),
    });
  };

  const handleDeleteNote = async (contactId, noteId) => {
    const contact = contactsById[contactId];
    const current = contact?.notes || openPerson?.notes || [];
    const nextNotes = current.filter((x) => x.id !== noteId);
    const ok = await handlePatch(
      contactId,
      { metadata: { ...(contact?.metadata || {}), notes: nextNotes } },
      "Note deleted.",
    );
    if (!ok) return;
    setOpenPerson((p) => {
      if (!p || p.contactId !== contactId) return p;
      const remaining = p.notes.filter((x) => x.id !== noteId);
      return remaining.length ? { ...p, notes: remaining } : null;
    });
  };

  const handleDeleteAllNotes = async (person) => {
    const contact = contactsById[person.contactId];
    const ok = await handlePatch(
      person.contactId,
      { metadata: { ...(contact?.metadata || {}), notes: [] } },
      "All notes deleted.",
    );
    if (ok) setOpenPerson((p) => (p && p.contactId === person.contactId ? null : p));
  };

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Notes"
        description="Every note left on a contact, in one feed. Search across notes, or open a contact to add and edit theirs."
      />

      <StatsBar stats={stats} columns={3} />

      <Toolbar>
        <FilterDropdown
          value={sort}
          onValueChange={setSort}
          options={NOTE_SORT_OPTIONS}
          height="h-9"
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search notes or people…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your notes" onRetry={retryLoad} />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading notes" />
        </div>
      ) : filtered.length ? (
        <div className="space-y-2">
          {filtered.map((p) => (
            <div
              key={p.contactId}
              className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-subtle p-4 transition-colors hover:bg-surface-hover"
            >
              <button
                type="button"
                onClick={() => setOpenPerson(p)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-xs font-semibold text-foreground">
                  {initials(p.contactName, p.contactEmail) || "?"}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {p.contactName || p.contactEmail || "Unknown contact"}
                  </p>
                  <p className="mt-1 line-clamp-1 text-sm text-text-secondary">
                    {p.notes[0]?.body || "—"}
                  </p>
                  <p className="mt-1 text-xs text-text-tertiary">
                    {p.notes.length} {p.notes.length === 1 ? "note" : "notes"}
                  </p>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-xs text-text-tertiary">
                  {formatDate(p.latestAt)}
                </span>
                <ActionMenu
                  label="Note actions"
                  items={[
                    {
                      icon: Trash2,
                      label: "Delete all notes",
                      variant: "destructive",
                      onSelect: () => setDeleteAllTarget(p),
                    },
                  ]}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={StickyNote}
            title={search.trim() ? "No notes match" : "No notes yet"}
            description={
              search.trim()
                ? "Try a different search."
                : "Open a contact from the Contact Book or Guest List to leave your first note — it'll show up here."
            }
            action={
              search.trim() ? (
                <Button
                  variant="outline"
                  className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                  onClick={() => setSearch("")}
                >
                  Clear search
                </Button>
              ) : null
            }
          />
        </div>
      )}

      <Sheet open={!!openPerson} onOpenChange={(o) => !o && setOpenPerson(null)}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-md">
          {openPerson ? (
            <div className="flex h-full flex-col">
              <SheetHeader className="border-b border-border">
                <div className="flex items-center gap-3 pr-8">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-sm font-semibold text-foreground">
                    {initials(openPerson.contactName, openPerson.contactEmail) ||
                      "?"}
                  </div>
                  <div className="min-w-0">
                    <SheetTitle className="truncate">
                      {openPerson.contactName ||
                        openPerson.contactEmail ||
                        "Unknown contact"}
                    </SheetTitle>
                    <SheetDescription className="truncate">
                      {openPerson.notes.length}{" "}
                      {openPerson.notes.length === 1 ? "Note" : "Notes"}
                      {openPerson.contactEmail
                        ? ` · ${openPerson.contactEmail}`
                        : ""}
                    </SheetDescription>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label="Open profile"
                    className="ml-auto shrink-0 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                    onClick={() => {
                      const id = openPerson.contactId;
                      setOpenPerson(null);
                      openForContact(id);
                    }}
                  >
                    <User2 className="h-4 w-4" />
                  </Button>
                </div>
              </SheetHeader>


              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
                {openPerson.notes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg border border-border bg-surface-card px-3 py-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm text-foreground">
                        {n.body || "—"}
                      </p>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete note"
                        className="-mr-1 shrink-0 text-text-tertiary hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300"
                        onClick={() => handleDeleteNote(openPerson.contactId, n.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <p className="mt-1.5 text-xs text-text-tertiary">
                      {formatDateTime(n.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog
        open={!!deleteAllTarget}
        onOpenChange={(o) => !o && setDeleteAllTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete all notes</DialogTitle>
            <DialogDescription>
              Delete all {deleteAllTarget?.notes.length}{" "}
              {deleteAllTarget?.notes.length === 1 ? "note" : "notes"} on{" "}
              <span className="font-medium text-foreground">
                {deleteAllTarget?.contactName ||
                  deleteAllTarget?.contactEmail ||
                  "this contact"}
              </span>
              ? This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteAllTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                handleDeleteAllNotes(deleteAllTarget);
                setDeleteAllTarget(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete all
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ContactDrawer
        contact={openContact}
        projectId={projectId}
        userId={userId}
        attendedEvents={[]}
        onPatch={handlePatch}
        onDelete={() => {
          toast.message("Delete contacts from the Contact Book.");
          setOpenContact(null);
        }}
        onClose={() => setOpenContact(null)}
      />
    </MainScreenWrapper>
  );
}

export default NotesScreen;
