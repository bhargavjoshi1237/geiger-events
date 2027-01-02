"use client";

import { Image as ImageIcon, ClipboardCheck, Receipt } from "lucide-react";

import { CoverImageCard } from "@/components/internal/shared/records/record_fields";
import { uploadConferenceImage } from "@/lib/supabase/storage";
import { c } from "@/components/internal/shared/records/builders";
import { resolveRoomState } from "@/lib/live/state";
import { TIER_MAP } from "../constants";
import { RoomSales } from "../room_sales";

// Pieces every Conference module draws on. The generic column/stat/filter/field
// factories are shared suite-wide (records/builders.jsx); what lives here is
// only what is specific to this area — the media section bound to this area's
// uploader, and the small formatters the module configs reuse.

// A media tab for the adaptive detail, backed by the conference uploader.
export const mediaSection = (label, title, aspect, frameClassName) => ({
  key: "media",
  label,
  icon: ImageIcon,
  desc: `The ${title.toLowerCase()} shown for this record.`,
  render: ({ record, commit }) => (
    <CoverImageCard
      record={record}
      commit={commit}
      upload={uploadConferenceImage}
      aspect={aspect}
      frameClassName={frameClassName}
    />
  ),
});

// An inline image field for a create dialog / detail section (no media tab).
export const imageField = (label, hint, aspect) => ({
  key: "coverUrl",
  label,
  hint,
  type: "image",
  scope: "root",
  upload: uploadConferenceImage,
  aspect,
  placeholder: `Upload a ${label.toLowerCase()}`,
});

export const TIER_VALUES = Object.keys(TIER_MAP);

// A promoted starts_at instant as a short local "10 Aug, 14:00". Legacy rows
// still holding display text ("Day 1 · 09:00") fall back to that text.
export const scheduleLabel = (r) => {
  const ms = r.startsAt ? new Date(r.startsAt).getTime() : NaN;
  if (!Number.isFinite(ms)) return r.config.scheduledFor || r.config.premiereAt || "";
  return new Date(ms).toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

// What guests see right now: the schedule and the Go live buttons, not the status typed by hand.
export const liveNow = (r) => {
  const { state } = resolveRoomState(r);
  return state === "Live" || (state === "Manual" && r.status === "Live");
};

// Sum one measured presence metric across the loaded rows.
export const presenceSum = (records, presence, key) =>
  records.reduce((s, r) => s + (presence[r.id]?.[key] || 0), 0);

// The access section every gated module shares. `sell: false` is for rooms that can't be sold on their own.
export const accessSection = (desc, { sell = true } = {}) => ({
  key: "access",
  label: "Access",
  icon: ClipboardCheck,
  desc,
  fields: [c("access", "Who gets in", "access", { sell })],
});

// Who bought or rented one room or recording on its own.
export const salesSection = {
  key: "sales",
  label: "Sales",
  icon: Receipt,
  desc: "People who bought or rented this on its own.",
  render: ({ record }) => <RoomSales record={record} />,
};
