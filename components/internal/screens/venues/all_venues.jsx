"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Building2, Copy, Pencil, Plus, Trash2 } from "lucide-react";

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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { newId } from "@/components/internal/screens/events/sample_data";
import {
  listVenues,
  createVenue,
  updateVenue,
  softDeleteVenue,
} from "@/lib/supabase/venues";
import { getUser } from "@/lib/supabase/user";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { putBack, settle } from "@/lib/settle";
import { useProject } from "@/context/project-context";
import {
  VENUE_STATUS_MAP,
  VENUE_TYPE_MAP,
  VENUE_STATUS_FILTER_OPTIONS,
  VENUE_TYPE_FILTER_OPTIONS,
  VENUE_TYPE_OPTIONS,
  venueCapacity,
  venueLocation,
} from "./constants";
import { VenueDetailScreen } from "./venue_detail";

const EMPTY_DRAFT = { name: "", type: "Indoor", city: "" };

function CreateVenueDialog({ open, onOpenChange, onCreate }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = () => {
    if (!draft.name.trim()) {
      flagField("Venue name", "Give your venue a name first.");
      return;
    }
    onCreate({ ...draft });
    setDraft(EMPTY_DRAFT);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-background">
        <DialogHeader>
          <DialogTitle>Add Venue</DialogTitle>
          <DialogDescription>
            Set the essentials now — you can add location, capacity, amenities,
            and photos in the venue editor.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="grid gap-4"
        >
          <Field label="Venue name" htmlFor="venue-name">
            <Input
              id="venue-name"
              value={draft.name}
              onChange={(e) => set("name")(e.target.value)}
              placeholder="e.g. The Glasshouse"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Type">
              <Select value={draft.type} onValueChange={set("type")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VENUE_TYPE_OPTIONS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="City">
              <Input
                value={draft.city}
                onChange={(e) => set("city")(e.target.value)}
                placeholder="e.g. London"
              />
            </Field>
          </div>
        </form>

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
            Add Venue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VenuesScreen() {
  const [venues, setVenues] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const { venueId, openVenue, closeVenue } = useWorkspaceUrl();
  const { projectId } = useProject();
  const [userId, setUserId] = useState(null);

  const selectedVenue = useMemo(
    () => (venueId ? venues.find((v) => v.id === venueId) || null : null),
    [venueId, venues],
  );

  useEffect(() => {
    let alive = true;
    listVenues(projectId).then((rows) => {
      if (!alive) return;
      setVenues(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const filtered = useMemo(() => {
    return venues.filter((v) => {
      if (status !== "all" && v.status !== status) return false;
      if (type !== "all" && v.type !== type) return false;
      if (
        search &&
        !`${v.name} ${v.city} ${v.address} ${v.region}`
          .toLowerCase()
          .includes(search.toLowerCase())
      )
        return false;
      return true;
    });
  }, [venues, search, status, type]);

  const stats = useMemo(() => {
    const active = venues.filter((v) => v.status === "Active").length;
    const capacity = venues.reduce((s, v) => s + venueCapacity(v), 0);
    const cities = new Set(
      venues.map((v) => (v.city || "").trim().toLowerCase()).filter(Boolean),
    ).size;
    return [
      { label: "Total venues", value: String(venues.length), footer: `${active} active` },
      { label: "Total capacity", value: capacity.toLocaleString("en-US"), footer: "Across all venues" },
      { label: "Active", value: String(active), footer: "Bookable now" },
      { label: "Cities", value: String(cities), footer: "Distinct locations" },
    ];
  }, [venues]);

  const persistCreate = (venue, success) =>
    settle(createVenue(venue), {
      success,
      error: `Couldn't add "${venue.name}". Try again.`,
      undo: () => setVenues((prev) => prev.filter((v) => v.id !== venue.id)),
      onSaved: (saved) => setVenues((prev) => prev.map((v) => (v.id === saved.id ? saved : v))),
    });

  const handleCreate = (draft) => {
    const newVenue = {
      id: newId(),
      name: draft.name.trim(),
      type: draft.type || "Indoor",
      status: "Active",
      description: "",
      address: "",
      city: draft.city || "",
      region: "",
      postcode: "",
      country: "",
      timezone: "Europe/London",
      latitude: null,
      longitude: null,
      parkingNotes: "",
      transitNotes: "",
      seatedCapacity: 0,
      standingCapacity: 0,
      spaces: 1,
      amenities: [],
      contactName: "",
      contactEmail: "",
      contactPhone: "",
      website: "",
      coverUrl: "",
      gallery: [],
      createdBy: userId,
      projectId,
    };
    setVenues((prev) => [newVenue, ...prev]);
    persistCreate(newVenue, `"${newVenue.name}" added.`);
  };

  const handleUpdate = (updated) => {
    const before = venues.find((v) => v.id === updated.id);
    setVenues((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    return settle(updateVenue(updated.id, updated), {
      error: "Couldn't save the venue. Your edits are still in the editor, so try again.",
      undo: () => setVenues((prev) => prev.map((v) => (v === updated ? before : v))),
    });
  };

  const handleDelete = (venue) => {
    setDeleteTarget(null);
    const index = venues.findIndex((v) => v.id === venue.id);
    setVenues((prev) => prev.filter((v) => v.id !== venue.id));
    settle(softDeleteVenue(venue.id), {
      success: `Deleted "${venue.name}".`,
      error: `Couldn't delete "${venue.name}". Try again.`,
      undo: () => setVenues((prev) => putBack(prev, venue, index)),
    });
  };

  const handleDuplicate = (venue) => {
    const copy = {
      ...venue,
      id: newId(),
      name: `${venue.name} (copy)`,
      createdBy: userId,
      projectId,
      coverUrl: "",
      gallery: [],
    };
    setVenues((prev) => [copy, ...prev]);
    persistCreate(copy, `Duplicated "${venue.name}".`);
  };

  const columns = [
    {
      key: "name",
      header: "Venue",
      render: (v) => (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-foreground">{v.name}</span>
          <span className="text-xs text-text-secondary">
            {venueLocation(v) || "No location set"}
          </span>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (v) => (
        <Badge variant={VENUE_TYPE_MAP[v.type]?.variant || "neutral"}>
          {v.type}
        </Badge>
      ),
    },
    {
      key: "capacity",
      header: "Capacity",
      align: "right",
      className: "text-right tabular-nums text-muted-foreground",
      render: (v) => {
        const cap = venueCapacity(v);
        return cap ? cap.toLocaleString("en-US") : "—";
      },
    },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusPill status={v.status} map={VENUE_STATUS_MAP} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (v) => (
        <ActionMenu
          label={`Actions for ${v.name}`}
          items={[
            { icon: Pencil, label: "Edit", onSelect: () => openVenue(v.id) },
            { icon: Copy, label: "Duplicate", onSelect: () => handleDuplicate(v) },
            { separator: true },
            {
              icon: Trash2,
              label: "Delete",
              variant: "destructive",
              onSelect: () => setDeleteTarget(v),
            },
          ]}
        />
      ),
    },
  ];

  if (selectedVenue) {
    return (
      <VenueDetailScreen
        venue={selectedVenue}
        onBack={closeVenue}
        onUpdate={handleUpdate}
      />
    );
  }

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Venues"
        description="Reusable places you host events at — with location, capacity, amenities, and contacts. Pick a venue when creating an event to fill everything in."
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> Add Venue
          </Button>
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex items-center gap-2">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={VENUE_STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={type}
            onValueChange={setType}
            options={VENUE_TYPE_FILTER_OPTIONS}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search venues, cities…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your venues" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading venues" />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(v) => v.id}
          onRowClick={(v) => openVenue(v.id)}
          empty={
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={Building2}
                title={venues.length ? "No venues match your filters" : "No venues yet"}
                description={
                  venues.length
                    ? "Try clearing the search or filters, or add a new venue."
                    : "Add your first venue to reuse it across events — location, capacity, amenities, and contacts in one place."
                }
                action={
                  <Button
                    className="bg-primary text-primary-foreground hover:bg-primary/90"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="h-4 w-4" /> Add Venue
                  </Button>
                }
              />
            </div>
          }
        />
      )}

      <CreateVenueDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={handleCreate}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete venue</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>
              ? Events already linked keep their saved address. This can&apos;t be
              undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => handleDelete(deleteTarget)}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

export default VenuesScreen;
