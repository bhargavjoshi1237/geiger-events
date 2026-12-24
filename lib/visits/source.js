// Where a visitor came from and what they are on, from the page's own address and what the browser says. Pure.

const SEARCH = { google: "Google", bing: "Bing", duckduckgo: "DuckDuckGo", yahoo: "Yahoo", ecosia: "Ecosia", yandex: "Yandex", baidu: "Baidu", brave: "Brave Search", qwant: "Qwant", startpage: "Startpage" };
const SOCIAL = { facebook: "Facebook", "fb.com": "Facebook", "fb.me": "Facebook", instagram: "Instagram", linkedin: "LinkedIn", "lnkd.in": "LinkedIn", twitter: "X", "t.co": "X", "x.com": "X", tiktok: "TikTok", youtube: "YouTube", "youtu.be": "YouTube", reddit: "Reddit", pinterest: "Pinterest", threads: "Threads", "bsky.app": "Bluesky", mastodon: "Mastodon" };
const CHAT = { whatsapp: "WhatsApp", "wa.me": "WhatsApp", telegram: "Telegram", "t.me": "Telegram", discord: "Discord", slack: "Slack", messenger: "Messenger" };
const MAIL = { "mail.google": "Gmail", outlook: "Outlook", "mail.yahoo": "Yahoo Mail", "proton.me": "Proton Mail" };
const PAID = /^(cpc|ppc|cpm|paid|paid.?social|paid.?search|display|ads?|banner|retargeting)$/;
const MEDIUM = { email: "Email", newsletter: "Email", "e-mail": "Email", social: "Social", "social-media": "Social", organic: "Search", referral: "Other websites", sms: "Text message", whatsapp: "Chat apps", qr: "Printed code", print: "Printed code", poster: "Printed code", affiliate: "Partners", partner: "Partners", influencer: "Partners" };

const clean = (value, max = 80) => String(value ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

// "instagram" matches any part of the host name, "t.co" only the whole end of it.
const named = (names, host) => Object.entries(names).find(([key]) => (key.includes(".") ? host === key || host.endsWith(`.${key}`) || host.startsWith(`${key}.`) : host.split(".").includes(key)))?.[1] || "";

function hostOf(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === "android-app:") return hostname.split(".").reverse().join(".");
    return protocol === "http:" || protocol === "https:" ? hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

// { channel, source, campaign } from the page's query and the page before it. Link tags win over the referrer, and our own pages count as nothing.
export function sourceOf({ query = "", referrer = "", ownHost = "" } = {}) {
  const q = new URLSearchParams(String(query).slice(0, 2000));
  const tag = clean(q.get("utm_source") || q.get("source"));
  const medium = clean(q.get("utm_medium")).toLowerCase();
  const campaign = clean(q.get("utm_campaign"), 120);
  const host = hostOf(referrer);
  const from = host && host !== ownHost.toLowerCase().replace(/^www\./, "").split(":")[0] ? host : "";
  const place = (text) => {
    for (const [names, channel] of [[MAIL, "Email"], [SEARCH, "Search"], [SOCIAL, "Social"], [CHAT, "Chat apps"]]) {
      const source = named(names, text);
      if (source) return { channel, source };
    }
    return null;
  };
  const paid = PAID.test(medium) || ["gclid", "gbraid", "wbraid", "msclkid"].some((k) => q.has(k));
  if (tag || medium || paid) {
    const known = place(tag.toLowerCase()) || (tag ? null : place(from));
    const source = known?.source || tag || from || medium || "Ad click";
    return { channel: paid ? "Ads" : MEDIUM[medium] || known?.channel || "Tagged link", source, campaign };
  }
  if (from) return { ...(place(from) || { channel: "Other websites", source: clean(from) }), campaign };
  return { channel: "Direct", source: "Direct", campaign };
}

export function deviceOf(agent = "") {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(agent)) return "tablet";
  return /mobi|iphone|ipod|android/i.test(agent) ? "phone" : "computer";
}
