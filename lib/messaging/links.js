// The addresses in a message. The row's own id is the key: it is random and only that person was sent it.
// They sit under /e/ because that is what geiger.studio already lets people open without signing in.

export const messageUrl = (baseUrl, sendId, page) => `${baseUrl}/e/m/${sendId}/${page}`;

export const messageUrls = (baseUrl, sendId, { track = true } = {}) => ({
  unsubscribe: messageUrl(baseUrl, sendId, "unsubscribe"),
  oneClick: messageUrl(baseUrl, sendId, "one-click"),
  reply: (answer) => `${messageUrl(baseUrl, sendId, "reply")}${answer ? `?answer=${answer}` : ""}`,
  ...(track ? { open: messageUrl(baseUrl, sendId, "open"), go: (i) => `${messageUrl(baseUrl, sendId, "go")}?l=${i}` } : {}),
});

// Mail apps show their own unsubscribe button from these two.
export const unsubscribeHeaders = (urls) => ({
  "List-Unsubscribe": `<${urls.oneClick}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

// A name may not break out of the From header.
export function fromHeader(name, address = process.env.GEIGER_EMAIL_FROM_ADDRESS || "noreply@geiger.studio") {
  const clean = String(name || "").replace(/[\r\n"<>\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 70);
  return clean ? `"${clean}" <${address}>` : undefined;
}
