// A message carries the person's words, the text of any files they attached, and notes from the app. The chat shows only the words and file names.

export const MAX_MESSAGE = 20000;
export const MAX_WORDS = 6000;

const ATTACHED = /<attached name="([^"]*)">\n([\s\S]*?)\n<\/attached>/g;
const NOTE = /<note>([\s\S]*?)<\/note>/g;

// Tags inside a file's own text can't close ours early.
const plain = (text) => String(text ?? "").replace(/<(\/?)(attached|note)\b/gi, "‹$1$2");
const plainName = (name) => plain(name).replace(/["\n]/g, " ").trim() || "File";

// Files share whatever room the words leave. `cut` names the ones that didn't fit whole.
export function composeMessage({ text = "", files = [], notes = [] }) {
  const words = plain(text.trim()).slice(0, MAX_WORDS);
  const tail = notes.length ? `\n\n<note>${plain(notes.join(" "))}</note>` : "";
  let room = MAX_MESSAGE - words.length - tail.length - 200;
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
  return { text: [opening, ...parts].join("\n\n") + tail, cut };
}

export function parseMessage(text) {
  const files = [...String(text ?? "").matchAll(ATTACHED)].map((match) => match[1]);
  const words = String(text ?? "").replace(ATTACHED, "").replace(NOTE, "").trim();
  return { text: words, files };
}
