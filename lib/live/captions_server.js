import { rows } from "@/lib/conference/db";
import { deleteConnection, loadConnection, noteConnection, saveConnection } from "@/lib/connections/store";
import { adminClient } from "@/lib/supabase/admin";

import { checkKey, readTranscript, readVtt, startTranscript } from "./assembly.js";
import { CAPTION_LANGUAGES, countWords, mediaFile, plainWords, toVtt } from "./captions.js";

const KIND = "assemblyai";
const MINUTE = 60_000;
const iso = (ms) => new Date(ms).toISOString();
const save = (sb, id, change) => rows(sb.from("recording_captions").update({ ...change, updated_at: iso(Date.now()) }).eq("id", id).select("id"), "captions");
const fail = (sb, id, error) => save(sb, id, { status: "failed", error: String(error).slice(0, 300) });

export async function connectAssembly(sb, { projectId, userId, key, region }) {
  const account = { key: String(key || "").trim(), region: region === "eu" ? "eu" : "us" };
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(account.key)) return { error: "Paste the API key from your AssemblyAI dashboard." };
  const answer = await checkKey(account);
  if (!answer.ok) return { error: answer.error };
  await saveConnection(sb, { projectId, kind: KIND, userId, credentials: account, info: { keyEnd: account.key.slice(-4), region: account.region } });
  return { ok: true };
}

export const disconnectAssembly = (sb, projectId) => deleteConnection(sb, projectId, KIND);

// Sends one recording to AssemblyAI. The row is written first, so a cut-off request never leaves work nobody knows about.
export async function startCaptions(sb, record, { language, userId }) {
  const url = mediaFile(record.config?.videoUrl);
  if (!url) return { error: "This video isn't a direct link to a file, so captions can't be made here. YouTube and Vimeo make their own." };
  const connection = await loadConnection(sb, record.project_id, KIND);
  if (!connection) return { error: "Connect AssemblyAI first." };
  const open = await rows(sb.from("recording_captions").select("id").eq("recording_id", record.id).in("status", ["queued", "processing"]).limit(1), "captions");
  if (open.length) return { error: "Captions for this video are already being made." };
  const code = CAPTION_LANGUAGES.some(([c]) => c && c === language) ? language : "";
  const [row] = await rows(sb.from("recording_captions").insert({ project_id: record.project_id, recording_id: record.id, source_url: url, language: code, created_by: userId, check_after: iso(Date.now() + 5 * MINUTE) }).select("id"), "captions");
  const sent = await startTranscript(connection.credentials, { url, language: code });
  if (sent.denied) await noteConnection(sb, record.project_id, KIND, { ok: false, error: sent.error });
  if (!sent.ok || !sent.data?.id) {
    await fail(sb, row.id, sent.error || "AssemblyAI didn't take the video.");
    return { error: sent.error || "AssemblyAI didn't take the video." };
  }
  await save(sb, row.id, { status: "processing", provider_id: String(sent.data.id), check_after: iso(Date.now() + MINUTE) });
  return { ok: true };
}

export async function addCaptionFile(sb, record, { text, language, userId }) {
  if (!mediaFile(record.config?.videoUrl)) return { error: "Captions only show on videos that play from a direct file link." };
  const file = toVtt(text);
  if (file.error) return file;
  const transcript = plainWords(file.vtt);
  await rows(sb.from("recording_captions").insert({ project_id: record.project_id, recording_id: record.id, source: "file", language: CAPTION_LANGUAGES.some(([c]) => c && c === language) ? language : "", status: "ready", vtt: file.vtt, transcript, words: countWords(transcript), created_by: userId }).select("id"), "captions");
  return { ok: true };
}

async function checkOne(sb, row, accounts) {
  const age = Date.now() - Date.parse(row.created_at);
  if (!row.provider_id) return fail(sb, row.id, "It didn't start. Try again.");
  if (!accounts.has(row.project_id)) accounts.set(row.project_id, await loadConnection(sb, row.project_id, KIND));
  const connection = accounts.get(row.project_id);
  if (!connection) return fail(sb, row.id, "AssemblyAI was disconnected before this finished.");
  const later = () => (age > 24 * 60 * MINUTE ? fail(sb, row.id, "AssemblyAI didn't finish within a day.") : null);
  const answer = await readTranscript(connection.credentials, row.provider_id);
  if (answer.denied) await noteConnection(sb, row.project_id, KIND, { ok: false, error: answer.error });
  if (!answer.ok) return answer.retry ? later() : fail(sb, row.id, answer.error);
  const { status, error, text, confidence, audio_duration: seconds, language_code: language } = answer.data;
  if (status === "error") return fail(sb, row.id, error || "AssemblyAI couldn't read this video.");
  if (status !== "completed") return later();
  const file = await readVtt(connection.credentials, row.provider_id);
  if (!file.ok) return file.retry ? later() : fail(sb, row.id, file.error);
  const vtt = toVtt(file.data);
  if (vtt.error) return fail(sb, row.id, "Nobody speaks in this video, so there's nothing to caption.");
  const transcript = String(text || "") || plainWords(vtt.vtt);
  return save(sb, row.id, { status: "ready", error: "", vtt: vtt.vtt, transcript, words: countWords(transcript), confidence: Number(confidence) || null, seconds: Math.round(Number(seconds)) || null, language: row.language || String(language || "").slice(0, 12) });
}

// Asks AssemblyAI about unfinished captions, about once a minute each.
export async function checkCaptions({ budgetMs = 30_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "No service role key." };
  const until = Date.now() + Math.max(0, budgetMs - 10_000);
  const due = await rows(sb.from("recording_captions").select("id,project_id,provider_id,language,created_at,check_after").in("status", ["queued", "processing"]).lte("check_after", iso(Date.now())).order("check_after").limit(40), "captions");
  const accounts = new Map();
  let checked = 0;
  for (const row of due) {
    if (Date.now() > until) break;
    // Whoever moves the time first has the row, so two runs never work on it together.
    const mine = await rows(sb.from("recording_captions").update({ check_after: iso(Date.now() + MINUTE) }).eq("id", row.id).eq("check_after", row.check_after).in("status", ["queued", "processing"]).select("id"), "claim");
    if (!mine.length) continue;
    checked += 1;
    try {
      await checkOne(sb, row, accounts);
    } catch (error) {
      console.error("[captions.check]", error);
    }
  }
  return { ok: true, checked };
}
