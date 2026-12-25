// Turns a message's content into what a person receives. Pure and shared: the editor's preview and the sender use the same code.

export const MERGE_TAGS = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "full_name", label: "Full name" },
  { key: "email", label: "Email" },
  { key: "event_name", label: "Event name" },
  { key: "event_date", label: "Event date" },
  { key: "venue", label: "Venue" },
  { key: "ticket_type", label: "Ticket type" },
  { key: "organizer", label: "Organizer" },
  { key: "event_link", label: "Event page link" },
];
const TAG_KEYS = new Set(MERGE_TAGS.map((t) => t.key));
const TAG = /\{\{\s*([a-z_]+)\s*(?:\|([^{}]*))?\}\}/gi;

export const escapeHtml = (v) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// {{first_name}} or {{first_name|friend}}: the value, then the text after the bar, then nothing.
export function fillTags(text, values = {}) {
  return String(text ?? "").replace(TAG, (_, key, fallback) => {
    const value = String(values[key.toLowerCase()] ?? "").replace(/[\r\n]+/g, " ").trim();
    return value || (fallback ?? "").trim();
  });
}

const everyText = (content) => [
  content?.subject, content?.previewText, content?.body, content?.pushTitle,
  ...(content?.blocks || []).flatMap((b) => [b.text, b.label, b.url, b.alt]),
];

// Tags the app doesn't know, so a typo is caught before anything goes out.
export function unknownTags(...contents) {
  const found = new Set();
  for (const text of contents.flatMap(everyText)) {
    for (const [, key] of String(text ?? "").matchAll(TAG)) if (!TAG_KEYS.has(key.toLowerCase())) found.add(`{{${key}}}`);
  }
  return [...found];
}

export function splitName(full) {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] || "", last: parts.length > 1 ? parts.slice(1).join(" ") : "" };
}

// Everything the tags can say about one person and one event.
export function mergeValues({ name = "", email = "", fallbackName = "", event = null, eventWhen = "", eventWhere = "", eventUrl = "", ticketType = "", organizer = "" } = {}) {
  const { first, last } = splitName(name);
  return {
    first_name: first || fallbackName,
    last_name: last,
    full_name: String(name || "").trim() || fallbackName,
    email,
    event_name: event?.name || "",
    event_date: eventWhen,
    venue: eventWhere,
    ticket_type: ticketType,
    organizer: organizer || event?.organizer || "",
    event_link: eventUrl,
  };
}

export const BLOCK_TYPES = ["heading", "text", "button", "image", "event", "rsvp", "divider"];

// Old campaigns hold one text body; newer ones hold blocks. Both come out as blocks.
export function toBlocks(content) {
  const blocks = Array.isArray(content?.blocks) ? content.blocks.filter((b) => BLOCK_TYPES.includes(b?.type)) : [];
  if (blocks.length) return blocks;
  return String(content?.body || "").trim() ? [{ id: "body", type: "text", text: content.body }] : [];
}

export const hasContent = (content) =>
  toBlocks(content).some((b) => ["event", "rsvp"].includes(b.type) || (b.type === "image" ? b.url : b.type === "button" ? b.label && b.url : String(b.text || "").trim()));

// A block can be kept for people with one contact tag.
const visible = (block, tags) => !block.onlyTag || tags.some((t) => String(t).toLowerCase() === String(block.onlyTag).toLowerCase());

const INLINE = /\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>")]+[^\s<>").,;:!?])|\*\*([^*\n]+)\*\*|(\{\{\s*event_link\s*\}\})/gi;
const isWeb = (url) => /^https?:\/\/[^\s/]+/i.test(url);
const isSafe = (url) => isWeb(url) || /^(mailto|tel):[^\s]+$/i.test(url);

export function renderEmail({ content, values = {}, tags = [], settings = {}, greeting = "", organizer = "", event = null, footerNote = "", urls = {} }) {
  const links = [];
  // `urls.go(i)` is the tracked address of link i; without it (previews) links stay as they are.
  const href = (raw, { track = true } = {}) => {
    const url = fillTags(raw, values).trim();
    if (!isSafe(url)) return "";
    if (!track || !isWeb(url) || !urls.go) return url;
    let at = links.indexOf(url);
    if (at < 0) at = links.push(url) - 1;
    return urls.go(at);
  };
  const plain = (raw) => escapeHtml(fillTags(raw, values));
  const anchor = (raw, label) => {
    const to = href(raw);
    return to ? `<a href="${escapeHtml(to)}" style="color:#111827;text-decoration:underline">${label}</a>` : label;
  };
  const inline = (raw) => {
    let out = "";
    let at = 0;
    const text = String(raw ?? "");
    for (const m of text.matchAll(INLINE)) {
      out += plain(text.slice(at, m.index));
      if (m[1]) out += anchor(m[2], plain(m[1]));
      else if (m[3]) out += anchor(m[3], escapeHtml(m[3]));
      else if (m[4]) out += `<strong>${plain(m[4])}</strong>`;
      else out += values.event_link ? anchor(m[5], escapeHtml(values.event_link)) : "";
      at = m.index + m[0].length;
    }
    return (out + plain(text.slice(at))).replace(/\n/g, "<br>");
  };
  const paragraphs = (raw) =>
    String(raw ?? "").replace(/\r/g, "").split(/\n{2,}/).filter((s) => s.trim())
      .map((s) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151">${inline(s.trim())}</p>`).join("");
  const button = (to, label, dark = true) =>
    `<a href="${escapeHtml(to)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 20px;border-radius:8px;border:1px solid #111827;background:${dark ? "#111827" : "#ffffff"};color:${dark ? "#ffffff" : "#111827"};font-size:14px;font-weight:600;text-decoration:none">${label}</a>`;

  const draw = {
    heading: (b) => (String(b.text || "").trim() ? `<h2 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#111827">${plain(b.text)}</h2>` : ""),
    text: (b) => paragraphs(b.text),
    button: (b) => {
      const to = href(b.url);
      return to && b.label ? `<div style="margin:4px 0 16px">${button(to, plain(b.label))}</div>` : "";
    },
    image: (b) => {
      const src = isWeb(b.url || "") ? b.url : "";
      if (!src) return "";
      const img = `<img src="${escapeHtml(src)}" alt="${plain(b.alt)}" width="504" style="display:block;width:100%;max-width:504px;height:auto;border-radius:10px;margin:0 0 16px">`;
      const to = b.link ? href(b.link) : "";
      return to ? `<a href="${escapeHtml(to)}">${img}</a>` : img;
    },
    divider: () => `<hr style="border:0;border-top:1px solid #e5e7eb;margin:8px 0 22px">`,
    event: () => {
      if (!event) return "";
      const line = (t) => (t ? `<p style="margin:0 0 4px;font-size:14px;color:#4b5563">${escapeHtml(t)}</p>` : "");
      const to = values.event_link ? href("{{event_link}}") : "";
      return `<div style="margin:0 0 18px;padding:18px;border:1px solid #e5e7eb;border-radius:10px"><p style="margin:0 0 8px;font-size:16px;font-weight:600;color:#111827">${escapeHtml(event.name || "Event")}</p>${line(values.event_date)}${line(values.venue)}${to ? `<div style="margin-top:12px">${button(to, "View event", false)}</div>` : ""}</div>`;
    },
    rsvp: () => (urls.reply
      ? `<div style="margin:4px 0 16px"><p style="margin:0 0 12px;font-size:15px;font-weight:600;color:#111827">Can you make it?</p>${button(urls.reply("yes"), "Yes, I'll be there")}${button(urls.reply("maybe"), "Maybe", false)}${button(urls.reply("no"), "No, I can't", false)}</div>`
      : ""),
  };

  const blocks = toBlocks(content).filter((b) => visible(b, tags));
  const body = (greeting ? paragraphs(greeting) : "") + blocks.map((b) => draw[b.type](b)).join("");
  const subject = fillTags(content?.subject, values).replace(/\s+/g, " ").trim();
  const preview = fillTags(content?.previewText, values).trim();
  const footer = [
    footerNote && escapeHtml(footerNote),
    [organizer, settings.footerAddress].filter(Boolean).map(escapeHtml).join(" · "),
    urls.unsubscribe && `<a href="${escapeHtml(urls.unsubscribe)}" style="color:#6b7280;text-decoration:underline">${escapeHtml(settings.unsubscribeText || "Unsubscribe from these emails")}</a>`,
  ].filter(Boolean).join("<br>");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
${preview ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preview)}</div>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">
<tr><td style="padding:28px 28px 12px">${organizer ? `<p style="margin:0 0 18px;font-size:13px;font-weight:600;color:#6b7280">${escapeHtml(organizer)}</p>` : ""}${body}</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #f0f0f0;font-size:12px;line-height:1.7;color:#6b7280">${footer}</td></tr>
</table></td></tr></table>${urls.open ? `<img src="${escapeHtml(urls.open)}" width="1" height="1" alt="" style="display:none">` : ""}</body></html>`;
  return { subject, html, links };
}

export const SMS_LIMIT = 1000;

// A text message. Marketing texts always say how to stop.
export function renderText({ content, values = {}, urls = {}, rsvp = false, optOutLine = "Reply STOP to opt out." }) {
  const body = fillTags(content?.body, values).trim();
  const parts = [body];
  if (rsvp && urls.reply) parts.push(`RSVP: ${urls.reply()}`);
  if (optOutLine && !/\bstop\b/i.test(body)) parts.push(optOutLine);
  return parts.filter(Boolean).join("\n").slice(0, SMS_LIMIT);
}

export function renderPush({ content, values = {} }) {
  return { title: fillTags(content?.pushTitle, values).trim().slice(0, 80), body: fillTags(content?.body, values).trim().slice(0, 240) };
}

// How many billed parts a text needs: 160 plain characters, or 70 once it holds anything outside the basic set.
export function smsSegments(text) {
  const s = String(text || "");
  const plain = /^[\x0a\x0d\x20-\x7e£¥èéùìòÇØøÅåÆæßÉÄÖÑÜ§¿äöñüà€¡Δ_ΦΓΛΩΠΨΣΘΞ]*$/.test(s);
  const [one, many] = plain ? [160, 153] : [70, 67];
  const length = plain ? s.length : [...s].reduce((n, c) => n + (c.codePointAt(0) > 0xffff ? 2 : 1), 0);
  return { length, segments: length <= one ? 1 : Math.ceil(length / many), unicode: !plain };
}
