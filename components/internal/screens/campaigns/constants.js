import {
  Mail,
  MessageSquare,
  MessageCircle,
  BellRing,
} from "lucide-react";

export const formatDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const formatDateTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
};

export const CHANNEL_MAP = {
  email: { label: "Email", icon: Mail, variant: "info", dotClass: "bg-sky-400" },
  sms: { label: "SMS", icon: MessageSquare, variant: "success", dotClass: "bg-emerald-400" },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, variant: "success", dotClass: "bg-teal-400" },
  push: { label: "Push", icon: BellRing, variant: "purple", dotClass: "bg-violet-400" },
};

export const CHANNEL_OPTIONS = [
  { value: "email", label: "Email" },
  { value: "sms", label: "SMS" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "push", label: "Push notification" },
];

export const CHANNEL_FILTER_OPTIONS = [
  { value: "all", label: "All channels" },
  ...CHANNEL_OPTIONS,
];

export const TYPE_MAP = {
  newsletter: { label: "Newsletter", variant: "neutral" },
  invite: { label: "Invite", variant: "purple" },
  reminder: { label: "Reminder", variant: "warning" },
  blast: { label: "Blast", variant: "info" },
  announcement: { label: "Announcement", variant: "neutral" },
};

export const TYPE_OPTIONS = [
  { value: "newsletter", label: "Newsletter" },
  { value: "invite", label: "Invite" },
  { value: "reminder", label: "Reminder" },
  { value: "blast", label: "Blast" },
  { value: "announcement", label: "Announcement" },
];

export const CAMPAIGN_STATUS_MAP = {
  draft: { label: "Draft", variant: "neutral", dotClass: "bg-zinc-400" },
  scheduled: { label: "Scheduled", variant: "warning", dotClass: "bg-amber-400" },
  sending: { label: "Sending", variant: "info", dotClass: "bg-sky-400" },
  sent: { label: "Sent", variant: "success", dotClass: "bg-emerald-400" },
  paused: { label: "Paused", variant: "outline", dotClass: "bg-zinc-600" },
};

export const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "draft", label: "Draft" },
  { value: "scheduled", label: "Scheduled" },
  { value: "sending", label: "Sending" },
  { value: "sent", label: "Sent" },
  { value: "paused", label: "Paused" },
];

export const titleCase = (text) => String(text || "").replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());

export const defaultContent = (channel = "email") => {
  const base = { templateId: "", sequenceId: "" };
  if (channel === "email")
    return { ...base, subject: "", previewText: "", body: "", blocks: [], greeting: true };
  if (channel === "push") return { ...base, pushTitle: "", body: "" };
  return { ...base, body: "" };
};

export const defaultAb = () => ({
  enabled: false,
  metric: "opens",
  split: 50,
  variantB: { subject: "", body: "" },
  winner: "",
});

export const defaultDeliverability = () => ({
  fromName: "",
  replyTo: "",
  footerAddress: "",
  unsubscribeText: "Unsubscribe from these emails",
  track: true,
  dailyCap: 0,
});

export const defaultPersonalization = () => ({
  greeting: "Hi {{first_name}},",
  fallbackName: "there",
  signOff: "",
});

export const SETTINGS_DEFAULTS = {
  deliverability: defaultDeliverability,
  personalization: defaultPersonalization,
};

export const withSettingsDefaults = (config, feature) => ({
  ...(SETTINGS_DEFAULTS[feature]?.() || {}),
  ...(config?.[feature] || {}),
});

export const AB_METRIC_OPTIONS = [
  { value: "opens", label: "Open rate" },
  { value: "clicks", label: "Click rate" },
];

export const defaultTemplateConfig = () => ({
  subject: "",
  previewText: "",
  body: "",
  blocks: [],
  greeting: true,
  category: "general",
});

export const TEMPLATE_CATEGORY_OPTIONS = [
  { value: "general", label: "General" },
  { value: "invite", label: "Invite" },
  { value: "reminder", label: "Reminder" },
  { value: "receipt", label: "Receipt" },
  { value: "announcement", label: "Announcement" },
];

export const LENS = {
  Newsletters: {
    channel: "email",
    type: "newsletter",
    lockChannel: true,
    title: "Newsletters",
    noun: "newsletter",
    description: "Write to your contacts, your guests or the people who follow you.",
  },
  "Email Invites": {
    channel: "email",
    type: "invite",
    lockChannel: true,
    title: "Email Invites",
    noun: "invite",
    description: "Invite people to an event. Each person answers yes, maybe or no with their own link.",
  },
  "SMS Invites": {
    channel: "sms",
    type: "invite",
    lockChannel: true,
    texting: true,
    title: "SMS Invites",
    noun: "invite",
    description: "Text invites through your own Twilio account. Each person gets their own link to answer.",
  },
  "WhatsApp Invites": {
    channel: "whatsapp",
    type: "invite",
    lockChannel: true,
    texting: true,
    title: "WhatsApp Invites",
    noun: "invite",
    description: "WhatsApp invites through your own Twilio account, using a template WhatsApp approved.",
  },
  "Text Blasts": {
    channel: "sms",
    type: "blast",
    lockChannel: true,
    texting: true,
    title: "Text Blasts",
    noun: "text blast",
    description: "One text to many people, through your own Twilio account.",
  },
  "Automated Reminders": {
    type: "reminder",
    title: "Automated Reminders",
    noun: "reminder",
    description: "Reminders that go out by themselves before an event, and move with it if the date changes.",
    banner:
      "Guests with a ticket already get one reminder by email the day before. Its switch is in Settings → Notifications.",
    bannerMore: "Add reminders here for anything on top of that.",
  },
  "Push Notifications": {
    channel: "push",
    type: "announcement",
    lockChannel: true,
    title: "Push Notifications",
    noun: "notification",
    description: "Notifications for people who use the Geiger Events app.",
  },
  "A/B Testing": {
    abOnly: true,
    title: "A/B Testing",
    noun: "campaign",
    description: "Campaigns sent in two versions, and how each version did.",
    banner: "To start a test, open an email or SMS campaign and turn on A/B Test.",
  },
  "Send Scheduling": {
    scheduledOnly: true,
    title: "Send Scheduling",
    noun: "campaign",
    description: "Everything waiting to go out, soonest first.",
  },
};
