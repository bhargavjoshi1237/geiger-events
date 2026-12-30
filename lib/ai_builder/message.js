// A message carries the person's words, the part of a reply they are answering, the text of any files, and notes from the app. The chat leaves out the file text and the notes.

export const MAX_MESSAGE = 20000;
export const MAX_WORDS = 6000;
export const MAX_QUOTE = 1200;
const MAX_TITLE = 60;

const ATTACHED = /<attached name="([^"]*)">\n([\s\S]*?)\n<\/attached>/g;
const QUOTE = /^<quote>\n([\s\S]*?)\n<\/quote>\n\n/;
const NOTE = /<note>([\s\S]*?)<\/note>/g;

// Tags inside a file's own text can't close ours early.
const plain = (text) => String(text ?? "").replace(/<(\/?)(attached|note|quote)\b/gi, "‹$1$2");
const plainName = (name) => plain(name).replace(/["\n]/g, " ").trim() || "File";

// Files share whatever room the words leave. `cut` names the ones that didn't fit whole.
export function composeMessage({ text = "", quote = "", files = [], notes = [] }) {
  const words = plain(text.trim()).slice(0, MAX_WORDS);
  const answering = quote ? `<quote>\n${plain(quoteOf(quote))}\n</quote>\n\n` : "";
  const tail = notes.length ? `\n\n<note>${plain(notes.join(" "))}</note>` : "";
  let room = MAX_MESSAGE - answering.length - words.length - tail.length - 200;
  const cut = [];
  const parts = files.map((file, i) => {
    const name = plainName(file.name);
    const share = Math.max(0, Math.floor(room / (files.length - i)) - name.length - 60);
    const body = plain(file.text.trim());
    const kept = body.length > share ? `${body.slice(0, share)}\n[The rest didn't fit.]` : body;
    if (body.length > share || file.complete === false) cut.push(name);
    room -= kept.length + name.length + 60;
    return `<attached name="${name}">\n${kept}\n</attached>`;
  });
  const opening = words || (files.length ? "Use what I attached." : "");
  return { text: answering + [opening, ...parts].join("\n\n") + tail, cut };
}

// The same message once more, files included. Its notes were about the event back then, so only new ones go along.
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
