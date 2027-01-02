export const EVENT_STATUS_MAP = {
  "On Sale": { label: "On Sale", variant: "success", dotClass: "bg-emerald-400" },
  "Sold out": { label: "Sold out", variant: "info", dotClass: "bg-sky-400" },
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
  Scheduled: { label: "Scheduled", variant: "purple", dotClass: "bg-violet-300" },
  Ended: { label: "Ended", variant: "outline", dotClass: "bg-[#525252]" },
};

export const EVENT_TYPE_MAP = {
  "In-person": { label: "In-person", variant: "neutral" },
  Online: { label: "Online", variant: "info" },
  Hybrid: { label: "Hybrid", variant: "purple" },
};

export const EVENT_TEAM_ROLES = [
  {
    value: "Owner",
    description: "The person who created the event. Can do everything on it.",
  },
  {
    value: "Admin",
    description: "Can edit and publish this event, see its orders and registrations, check people in and manage its team.",
  },
  {
    value: "Co-host",
    description: "Can edit this event and see and manage its registrations.",
  },
  {
    value: "Check-in staff",
    description: "Can see registrations and check people in.",
  },
  {
    value: "Viewer",
    description: "Can see this event, its registrations, orders and analytics.",
  },
];

export const EVENT_TEAM_ROLE_MAP = Object.fromEntries(
  EVENT_TEAM_ROLES.map((r) => [r.value, r]),
);

export const EVENT_TEAM_ROLE_FILTER_OPTIONS = [
  { value: "all", label: "All Roles" },
  ...EVENT_TEAM_ROLES.map((r) => ({ value: r.value, label: r.value })),
];

export function formatDate(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `${months[m - 1]} ${d}, ${y}`;
}

export function currency(n) {
  return `$${n.toLocaleString("en-US")}`;
}

export function initials(name) {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const newEventId = newId;

export function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function findEventById() {
  return null;
}

export const TEMPLATE_CATEGORY_MAP = {
  Community: { label: "Community", variant: "neutral" },
  Music: { label: "Music", variant: "purple" },
  Education: { label: "Education", variant: "info" },
  Online: { label: "Online", variant: "info" },
  Conference: { label: "Conference", variant: "success" },
  Social: { label: "Social", variant: "neutral" },
};

// Categories and icons are free text: the screen derives its category list from
// TEMPLATE_CATEGORY_MAP plus whatever templates already use, and `icon` is any
// lucide name chosen with the shared IconPicker.

export const SERIES_CADENCE_OPTIONS = [
  { value: "Weekly", label: "Weekly" },
  { value: "Monthly", label: "Monthly" },
  { value: "Quarterly", label: "Quarterly" },
  { value: "Custom", label: "Custom" },
];

export const SERIES_STATUS_OPTIONS = [
  { value: "Draft", label: "Draft" },
  { value: "Scheduled", label: "Scheduled" },
  { value: "On Sale", label: "On Sale" },
  { value: "Ended", label: "Ended" },
];

export const SERIES_VISIBILITY_OPTIONS = [
  { value: "Public", label: "Public" },
  { value: "Unlisted", label: "Unlisted" },
  { value: "Private", label: "Private" },
];

export const SERIES_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  ...SERIES_STATUS_OPTIONS,
];

export function emptySeriesSettings() {
  return { defaults: {}, recurrence: {}, eventOrder: [], followPage: false };
}
