import {
  Ticket,
  ClipboardCheck,
  UserCheck,
  RotateCcw,
  CreditCard,
  ScanLine,
  Clock,
  Rocket,
  CalendarClock,
  UserX,
  Mail,
  MessageSquare,
  Tag,
  ListChecks,
  Bell,
  Timer,
  Webhook,
  PencilLine,
  CheckSquare,
  GitBranch,
} from "lucide-react";

import { CONTACT_FIELDS, TIMED } from "@/lib/workflows/check";

export const CANVAS_FIT_VIEW = { padding: 0.35, maxZoom: 0.75 };

export const SNAP_SIZES = [8, 16, 24];

export const WORKFLOW_STATUS_MAP = {
  Active: { label: "Active", variant: "success", dotClass: "bg-emerald-400" },
  Paused: { label: "Paused", variant: "warning", dotClass: "bg-amber-400" },
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
};

export const SCOPE_MAP = {
  workspace: { label: "Workspace", variant: "info" },
  event: { label: "Event", variant: "purple" },
};

export const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "Active", label: "Active" },
  { value: "Paused", label: "Paused" },
  { value: "Draft", label: "Draft" },
];

export const TRIGGER_CATALOG = [
  {
    key: "ticket.purchased",
    label: "Ticket purchased",
    icon: Ticket,
    group: "Ticketing & registration",
    description: "Someone's order is confirmed, free ones included.",
  },
  {
    key: "registration.submitted",
    label: "Registration submitted",
    icon: ClipboardCheck,
    group: "Ticketing & registration",
    description: "Someone registers, whether or not they need approval.",
  },
  {
    key: "rsvp.confirmed",
    label: "RSVP confirmed",
    icon: UserCheck,
    group: "Ticketing & registration",
    description: "A guest's place is confirmed, by them or by your team.",
  },
  {
    key: "refund.issued",
    label: "Refund issued",
    icon: RotateCcw,
    group: "Ticketing & registration",
    description: "A refund is issued on an order.",
  },
  {
    key: "payment.failed",
    label: "Payment failed",
    icon: CreditCard,
    group: "Ticketing & registration",
    description: "A slow payment, like a bank debit, doesn't go through.",
  },
  {
    key: "attendee.checked_in",
    label: "Attendee checked in",
    icon: ScanLine,
    group: "Attendance & lifecycle",
    description: "An attendee is checked in at the door.",
  },
  {
    key: "waitlist.joined",
    label: "Waitlist joined",
    icon: Clock,
    group: "Attendance & lifecycle",
    description: "Someone joins an event waitlist.",
  },
  {
    key: "event.published",
    label: "Event published",
    icon: Rocket,
    group: "Attendance & lifecycle",
    description: "An event leaves draft. There's no guest, so use it to tell your team or another tool.",
  },
  {
    key: "event.starting_soon",
    label: "Event starting soon",
    icon: CalendarClock,
    group: "Attendance & lifecycle",
    description: "Runs once for each guest who is going, a set time before the event.",
    fields: [{ key: "hours", label: TIMED["event.starting_soon"].label, type: "number", default: String(TIMED["event.starting_soon"].hours) }],
  },
  {
    key: "attendee.no_show",
    label: "Attendee no-show",
    icon: UserX,
    group: "Attendance & lifecycle",
    description: "Runs for each guest who never checked in. Needs at least one check-in at the event.",
    fields: [{ key: "hours", label: TIMED["attendee.no_show"].label, type: "number", default: String(TIMED["attendee.no_show"].hours) }],
  },
];

export const CONDITION_CATALOG = [
  {
    key: "if.buyer_attribute",
    label: "If buyer attribute",
    icon: GitBranch,
    description: "VIP means tagged VIP, or a ticket type with VIP in its name.",
    fields: [
      {
        key: "attribute",
        label: "Attribute",
        type: "select",
        options: ["Is VIP", "Is returning", "Is first-time", "Is member"],
        default: "Is VIP",
      },
    ],
  },
  {
    key: "if.order_amount",
    label: "If order amount",
    icon: GitBranch,
    description: "Looks at the order's total.",
    fields: [
      {
        key: "operator",
        label: "Operator",
        type: "select",
        options: ["greater than", "less than", "equal to"],
        default: "greater than",
      },
      { key: "amount", label: "Amount", type: "number", default: "100" },
    ],
  },
  {
    key: "if.ticket_type",
    label: "If ticket type contains",
    icon: GitBranch,
    description: "Matches part of the ticket's name.",
    fields: [
      {
        key: "ticketType",
        label: "Ticket type",
        type: "text",
        default: "VIP",
      },
    ],
  },
  {
    key: "if.has_tag",
    label: "If has tag",
    icon: GitBranch,
    description: "Looks at the tags on their contact card.",
    fields: [{ key: "tag", label: "Tag", type: "tag", default: "" }],
  },
];

export const ACTION_CATALOG = [
  {
    key: "send.email",
    label: "Send email",
    icon: Mail,
    group: "Messaging & tagging",
    description: "Send an email to the guest.",
    fields: [
      { key: "templateId", label: "Email", type: "template", default: "" },
      { key: "subject", label: "Subject", type: "tagged", default: "" },
      { key: "body", label: "Text", type: "tagged", rows: 5, default: "", hideWhen: (c) => Boolean(c.templateId) },
    ],
  },
  {
    key: "send.sms",
    label: "Send SMS",
    icon: MessageSquare,
    group: "Messaging & tagging",
    description: "Text the guest from your Twilio account, if they agreed to texts.",
    fields: [{ key: "message", label: "Message", type: "tagged", rows: 3, default: "" }],
  },
  {
    key: "tag.add",
    label: "Add tag",
    icon: Tag,
    group: "Messaging & tagging",
    description: "Tag the guest. A contact is made if they don't have one.",
    fields: [{ key: "tag", label: "Tag", type: "tag", default: "" }],
  },
  {
    key: "tag.remove",
    label: "Remove tag",
    icon: Tag,
    group: "Messaging & tagging",
    description: "Take a tag off the guest's contact card.",
    fields: [{ key: "tag", label: "Tag", type: "tag", default: "" }],
  },
  {
    key: "segment.add",
    label: "Add to segment",
    icon: ListChecks,
    group: "Messaging & tagging",
    description: "Add the guest to one of your segments.",
    fields: [{ key: "segmentId", label: "Segment", type: "segment", default: "" }],
  },
  {
    key: "staff.notify",
    label: "Notify team",
    icon: Bell,
    group: "Messaging & tagging",
    description: "A notification for your organization's owners, admins and managers.",
    fields: [{ key: "message", label: "Message", type: "tagged", rows: 3, default: "" }],
  },
  {
    key: "flow.wait",
    label: "Wait / delay",
    icon: Timer,
    group: "Advanced",
    description: "Pause the workflow before the next step.",
    fields: [
      { key: "amount", label: "Amount", type: "number", default: "1" },
      {
        key: "unit",
        label: "Unit",
        type: "select",
        options: ["minutes", "hours", "days"],
        default: "hours",
      },
    ],
  },
  {
    key: "http.webhook",
    label: "Webhook",
    icon: Webhook,
    group: "Advanced",
    description: "Send the details as signed JSON to an address of yours.",
    fields: [
      {
        key: "method",
        label: "Method",
        type: "select",
        options: ["POST", "PUT"],
        default: "POST",
      },
      { key: "url", label: "Address", type: "text", default: "https://" },
      { key: "secret", label: "Signing secret", type: "secret", default: "" },
    ],
  },
  {
    key: "field.update",
    label: "Update contact",
    icon: PencilLine,
    group: "Advanced",
    description: "Fill in a detail on the guest's contact card.",
    fields: [
      { key: "field", label: "Detail", type: "select", options: Object.keys(CONTACT_FIELDS), default: "Company" },
      { key: "value", label: "New value", type: "tagged", default: "" },
    ],
  },
];

// Steps that can't be added any more, kept so an older workflow still shows their name.
const RETIRED = [{ key: "task.create", label: "Create task", icon: CheckSquare, description: "Not available. Remove this step." }];

const ALL_ENTRIES = [
  ...RETIRED,
  ...TRIGGER_CATALOG,
  ...CONDITION_CATALOG,
  ...ACTION_CATALOG,
];
const ENTRY_BY_KEY = Object.fromEntries(ALL_ENTRIES.map((e) => [e.key, e]));

export function catalogEntry(key) {
  return ENTRY_BY_KEY[key] || null;
}

export const TRIGGER_FILTER_OPTIONS = [
  { value: "all", label: "All triggers" },
  ...TRIGGER_CATALOG.map((t) => ({ value: t.key, label: t.label })),
];

export function groupByGroup(entries) {
  const groups = [];
  const index = new Map();
  for (const entry of entries) {
    const name = entry.group || "Other";
    if (!index.has(name)) {
      index.set(name, { group: name, items: [] });
      groups.push(index.get(name));
    }
    index.get(name).items.push(entry);
  }
  return groups;
}

// Signs what a webhook step sends, so the receiver can tell it's yours.
export const newSecret = () => `whsec_${Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("")}`;

export function defaultConfig(entry) {
  const config = {};
  for (const field of entry?.fields || []) {
    config[field.key] = field.type === "secret" ? newSecret() : field.default ?? "";
  }
  return config;
}

export function summarizeConfig(entry, config) {
  if (!entry?.fields?.length) return entry?.description || "";
  const parts = entry.fields
    .map((f) => {
      const v = config?.[f.key];
      // A template or segment is stored by id and a secret stays out of sight, so neither says anything here.
      if (v === undefined || v === null || v === "" || ["template", "segment", "secret"].includes(f.type)) return null;
      return `${f.label}: ${v}`;
    })
    .filter(Boolean);
  return parts.length ? parts.join(" · ") : entry?.description || "Not configured";
}

export const WORKFLOW_TEMPLATE_CATEGORY_MAP = {
  Ticketing: { label: "Ticketing", variant: "info" },
  Engagement: { label: "Engagement", variant: "purple" },
  Operations: { label: "Operations", variant: "neutral" },
  Reminders: { label: "Reminders", variant: "warning" },
};

export const WORKFLOW_TEMPLATE_CATEGORY_OPTIONS = [
  { value: "all", label: "All categories" },
  { value: "Ticketing", label: "Ticketing" },
  { value: "Engagement", label: "Engagement" },
  { value: "Operations", label: "Operations" },
  { value: "Reminders", label: "Reminders" },
];

export const WORKFLOW_TEMPLATES = [
  {
    id: "tmpl_vip_welcome",
    name: "VIP welcome on purchase",
    description:
      "When a VIP buys a ticket, send them a tailored welcome email right away.",
    category: "Ticketing",
    trigger: "ticket.purchased",
    steps: [
      { kind: "trigger", type: "ticket.purchased", config: {} },
      {
        kind: "condition",
        type: "if.buyer_attribute",
        config: { attribute: "Is VIP" },
      },
      {
        kind: "action",
        type: "send.email",
        config: {
          subject: "Welcome, {{first_name}}",
          body: "Thank you for getting a VIP ticket to {{event_name}}. We're looking after you on {{event_date}}, so reply to this email if there's anything you need.\n\n{{event_link}}",
        },
      },
    ],
  },
  {
    id: "tmpl_checkin_thanks",
    name: "Thank-you after check-in",
    description:
      "Email attendees a thank-you the moment they're checked in at the door.",
    category: "Engagement",
    trigger: "attendee.checked_in",
    steps: [
      { kind: "trigger", type: "attendee.checked_in", config: {} },
      {
        kind: "action",
        type: "send.email",
        config: { subject: "Thanks for coming to {{event_name}}", body: "It's good to have you here. Enjoy {{event_name}}, and tell us how it was by replying to this email." },
      },
    ],
  },
  {
    id: "tmpl_waitlist_notify",
    name: "Waitlist notification",
    description:
      "Text someone as soon as they join the waitlist and tag them for follow-up. Needs Twilio.",
    category: "Operations",
    trigger: "waitlist.joined",
    steps: [
      { kind: "trigger", type: "waitlist.joined", config: {} },
      {
        kind: "action",
        type: "send.sms",
        config: { message: "You're on the waitlist for {{event_name}}. We'll write to you if a place opens up." },
      },
      { kind: "action", type: "tag.add", config: { tag: "Waitlisted" } },
    ],
  },
  {
    id: "tmpl_event_reminder",
    name: "Event reminder",
    description:
      "Send a reminder email to registrants shortly before the event starts.",
    category: "Reminders",
    trigger: "event.starting_soon",
    steps: [
      { kind: "trigger", type: "event.starting_soon", config: {} },
      {
        kind: "action",
        type: "send.email",
        config: { subject: "{{event_name}} is coming up", body: "See you on {{event_date}} at {{venue}}.\n\n{{event_link}}" },
      },
    ],
  },
  {
    id: "tmpl_failed_payment",
    name: "Failed payment recovery",
    description:
      "Nudge the buyer to retry a failed payment and alert your team to follow up.",
    category: "Ticketing",
    trigger: "payment.failed",
    steps: [
      { kind: "trigger", type: "payment.failed", config: {} },
      {
        kind: "action",
        type: "send.email",
        config: { subject: "Your payment for {{event_name}} didn't go through", body: "Your bank didn't complete the payment, so your tickets aren't booked yet. You can try again here: {{event_link}}" },
      },
      {
        kind: "action",
        type: "staff.notify",
        config: { message: "A payment by {{full_name}} for {{event_name}} failed." },
      },
    ],
  },
  {
    id: "tmpl_big_spender",
    name: "Big-spender alert",
    description:
      "Flag high-value orders to your team and tag the buyer for VIP treatment.",
    category: "Operations",
    trigger: "ticket.purchased",
    steps: [
      { kind: "trigger", type: "ticket.purchased", config: {} },
      {
        kind: "condition",
        type: "if.order_amount",
        config: { operator: "greater than", amount: "250" },
      },
      {
        kind: "action",
        type: "staff.notify",
        config: { message: "{{full_name}} just placed an order over 250 for {{event_name}}." },
      },
      { kind: "action", type: "tag.add", config: { tag: "High value" } },
    ],
  },
];

export const RUN_STATUS_MAP = {
  Success: {
    label: "Success",
    variant: "success",
    dotClass: "bg-emerald-400",
    iconClass: "text-emerald-600 dark:text-emerald-400",
  },
  Failed: {
    label: "Failed",
    variant: "danger",
    dotClass: "bg-red-400",
    iconClass: "text-red-600 dark:text-red-400",
  },
  Running: {
    label: "Running",
    variant: "info",
    dotClass: "bg-sky-400",
    iconClass: "text-sky-600 dark:text-sky-400",
  },
  Skipped: {
    label: "Skipped",
    variant: "neutral",
    dotClass: "bg-[#737373]",
    iconClass: "text-[#737373]",
  },
};

export const RUN_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "Success", label: "Success" },
  { value: "Failed", label: "Failed" },
  { value: "Running", label: "Running" },
  { value: "Skipped", label: "Skipped" },
];

export function formatRelativeDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuration(ms) {
  const n = Number(ms);
  if (!n || Number.isNaN(n) || n < 0) return "—";
  if (n < 1000) return `${Math.round(n)}ms`;
  const s = n / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${rem}s`;
}
