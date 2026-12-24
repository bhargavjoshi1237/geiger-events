// Caption files and transcripts. Pure: used by the server, the dashboard and tests.

export const CAPTION_LANGUAGES = [["", "Find out by itself"], ["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["nl", "Dutch"], ["hi", "Hindi"], ["ja", "Japanese"], ["zh", "Chinese"], ["fi", "Finnish"], ["ko", "Korean"], ["pl", "Polish"], ["ru", "Russian"], ["tr", "Turkish"], ["uk", "Ukrainian"], ["vi", "Vietnamese"]];
export const languageName = (code) => CAPTION_LANGUAGES.find(([c]) => c && c === String(code || "").slice(0, 2))?.[1] || String(code || "").toUpperCase();

export const MAX_CAPTION_CHARS = 2_000_000;
const MEDIA = /\.(mp4|webm|ogg|ogv|mov|m4v|mp3|m4a|wav)$/i;
const TIME = /(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;
const CUE = new RegExp(`^\\s*${TIME.source}\\s*-->\\s*${TIME.source}`);

// Only a direct link to a file can be sent for captions, and only our own player can show them.
export function mediaFile(raw) {
  try {
    const url = new URL(String(raw || "").trim());
    return url.protocol === "https:" && MEDIA.test(url.pathname) ? url.href : "";
  } catch {
    return "";
  }
}

// A .vtt or .srt file as WebVTT, or an error to show.
export function toVtt(raw) {
  const text = String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!text) return { error: "The file is empty." };
  if (text.length > MAX_CAPTION_CHARS) return { error: "The file is too large to be captions." };
  const lines = text.split("\n");
  if (!lines.some((line) => CUE.test(line))) return { error: "This doesn't look like a caption file. Use a .vtt or .srt file." };
  const fixed = lines.map((line) => (CUE.test(line) ? line.replace(/(\d),(\d{1,3})/g, "$1.$2") : line)).join("\n");
  return { vtt: `${/^WEBVTT/.test(fixed) ? "" : "WEBVTT\n\n"}${fixed}\n` };
}

// The spoken words of a WebVTT file, without times, numbers and tags.
export function plainWords(vtt) {
  const out = [];
  for (const block of String(vtt || "").split(/\n{2,}/)) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => CUE.test(line));
    if (at < 0) continue;
    const said = lines.slice(at + 1).join(" ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (said && said !== out[out.length - 1]) out.push(said);
  }
  return out.join(" ");
}

export const countWords = (text) => String(text || "").split(/\s+/).filter(Boolean).length;
