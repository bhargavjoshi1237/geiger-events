// A message carries the person's words, the part of a reply they are answering, the parts of the page they pointed at, and notes from the app, which the chat leaves out. Files go beside it, as they are.

export const MAX_MESSAGE = 20000;
export const MAX_WORDS = 6000;
export const MAX_QUOTE = 1200;
const MAX_ABOUT = 1500;
const MAX_TITLE = 60;

// Chats from before files went along as they are hold the text that was read from each one.
const ATTACHED = /<attached name="([^"]*)">\n([\s\S]*?)\n<\/attached>/g;
const QUOTE = /^<quote>\n([\s\S]*?)\n<\/quote>\n\n/;
const NOTE = /<note>([\s\S]*?)<\/note>/g;
const SELECTED = /<selected name="([^"]*)"(?: picture="([^"]*)")?>\n[\s\S]*?\n<\/selected>\s*/g;

// Typed tags stay words, so nobody's text passes for a note or a quote.
const plain = (text) => String(text ?? "").replace(/<(\/?)(attached|note|quote|selected)\b/gi, "‹$1$2");
const inQuotes = (text) => String(text ?? "").replace(/[\p{Cc}<>"]/gu, " ");

// `picture` is the name of the file that shows this part, when there is one.
const selected = ({ label, about, picture }) =>
  `<selected name="${inQuotes(label)}"${picture ? ` picture="${inQuotes(picture)}"` : ""}>\n${plain(shorten(about, MAX_ABOUT))}\n</selected>\n\n`;

export function composeMessage({ text = "", quote = "", picks = [], hasFiles = false, notes = [] }) {
  const words = plain(text.trim()).slice(0, MAX_WORDS);
  const answering = quote ? `<quote>\n${plain(quoteOf(quote))}\n</quote>\n\n` : "";
  const tail = notes.length ? `\n\n<note>${plain(notes.join(" "))}</note>` : "";
  return answering + picks.map(selected).join("") + (words || (hasFiles ? "Use what I attached." : "")) + tail;
}

// The same message once more. Its notes were about the event back then, so only new ones go along.
export function repeatMessage(text, notes = []) {
  const bare = String(text ?? "").replace(NOTE, "").trimEnd();
  const tail = notes.length ? `\n\n<note>${plain(notes.join(" "))}</note>` : "";
  return bare.length + tail.length > MAX_MESSAGE ? bare : bare + tail;
}

// Without what the page itself says, so a link that is only on the page doesn't pass for one the person gave.
export const withoutPicks = (text) => String(text ?? "").replace(SELECTED, "");

export function parseMessage(text) {
  const all = String(text ?? "");
  const quote = all.match(QUOTE)?.[1] || "";
  const rest = all.replace(QUOTE, "");
  const files = [...rest.matchAll(ATTACHED)].map((match) => match[1]);
  const picks = [...rest.matchAll(SELECTED)].map(([, label, picture = ""]) => ({ label, picture }));
  return { text: withoutPicks(rest).replace(ATTACHED, "").replace(NOTE, "").trim(), files, quote, picks };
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
