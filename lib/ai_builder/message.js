// A message carries the person's words, the part of a reply they are answering, and notes from the app, which the chat leaves out. Files go beside it, as they are.

export const MAX_MESSAGE = 20000;
export const MAX_WORDS = 6000;
export const MAX_QUOTE = 1200;
const MAX_TITLE = 60;

// Chats from before files went along as they are hold the text that was read from each one.
const ATTACHED = /<attached name="([^"]*)">\n([\s\S]*?)\n<\/attached>/g;
const QUOTE = /^<quote>\n([\s\S]*?)\n<\/quote>\n\n/;
const NOTE = /<note>([\s\S]*?)<\/note>/g;

// Typed tags stay words, so nobody's text passes for a note or a quote.
const plain = (text) => String(text ?? "").replace(/<(\/?)(attached|note|quote)\b/gi, "‹$1$2");

export function composeMessage({ text = "", quote = "", hasFiles = false, notes = [] }) {
  const words = plain(text.trim()).slice(0, MAX_WORDS);
  const answering = quote ? `<quote>\n${plain(quoteOf(quote))}\n</quote>\n\n` : "";
  const tail = notes.length ? `\n\n<note>${plain(notes.join(" "))}</note>` : "";
  return answering + (words || (hasFiles ? "Use what I attached." : "")) + tail;
}

// The same message once more. Its notes were about the event back then, so only new ones go along.
export function repeatMessage(text, notes = []) {
  const bare = String(text ?? "").replace(NOTE, "").trimEnd();
  const tail = notes.length ? `\n\n<note>${plain(notes.join(" "))}</note>` : "";
  return bare.length + tail.length > MAX_MESSAGE ? bare : bare + tail;
}

export function parseMessage(text) {
  const all = String(text ?? "");
  const quote = all.match(QUOTE)?.[1] || "";
  const rest = all.replace(QUOTE, "");
  const files = [...rest.matchAll(ATTACHED)].map((match) => match[1]);
  return { text: rest.replace(ATTACHED, "").replace(NOTE, "").trim(), files, quote };
}

// Shortens at a word, so nothing ends halfway through one.
function shorten(text, most) {
  if (text.length <= most) return text;
  const cut = text.slice(0, most - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), most * 0.6)).trimEnd()}…`;
}

export const quoteOf = (text) => shorten(String(text ?? "").replace(/\n{3,}/g, "\n\n").trim(), MAX_QUOTE);

// A new chat is named after its first message, which costs nothing.
export function titleFor({ text = "", files = [] }) {
  const words = parseMessage(text).text.replace(/\s+/g, " ").trim();
  return shorten(words, MAX_TITLE) || files[0] || "";
}
