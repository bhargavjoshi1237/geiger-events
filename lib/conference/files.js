import { randomUUID } from "node:crypto";

import { adminClient } from "@/lib/supabase/admin";

import { rows } from "./db.js";
import { FILE_LIMIT, FILES_PER_PERSON, PHOTO_LIMIT, fileName, imageType } from "./file_rules.js";

export const BUCKET = "conference-files";
const MEDIA = "products";
const COLUMNS = "id,record_id,purpose,name,path,mime,size,uploaded_by,ready_at,created_at";

export const listFiles = (sb, recordId) => rows(sb.from("conference_files").select(COLUMNS).eq("record_id", recordId).not("ready_at", "is", null).order("created_at"), "files");
export const publicFile = (f) => ({ id: f.id, name: f.name, size: Number(f.size) || 0, purpose: f.purpose, mine: f.uploaded_by === "guest", at: f.created_at });

// Reserves a place for one file and signs its upload. The browser then sends the file straight to storage.
export async function startUpload(sb, record, { name, size, type, purpose, by = "guest" }) {
  const clean = fileName(name);
  if (!clean) return { error: "That file has no name." };
  if (!(Number(size) > 0) || Number(size) > FILE_LIMIT) return { error: "Files can be up to 50 MB." };
  if ((await listFiles(sb, record.id)).length >= FILES_PER_PERSON) return { error: `You can keep up to ${FILES_PER_PERSON} files here. Remove one first.` };
  const path = `${record.project_id}/${record.id}/${randomUUID()}-${clean.replace(/[^\w.-]+/g, "_").slice(-80)}`;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) throw new Error(`upload: ${error.message}`);
  const [file] = await rows(sb.from("conference_files").insert({ project_id: record.project_id, record_id: record.id, purpose: ["slides", "document"].includes(purpose) ? purpose : "other", name: clean, path, mime: String(type || "").slice(0, 100), size: Math.floor(Number(size)), uploaded_by: by }).select(COLUMNS), "file");
  return { file: { id: file.id }, upload: { bucket: BUCKET, path, token: data.token } };
}

// Counts a file as received only when storage really has it.
export async function finishUpload(sb, record, fileId) {
  const [file] = await rows(sb.from("conference_files").select(COLUMNS).eq("id", fileId).eq("record_id", record.id), "file");
  if (!file) return { error: "That file wasn't found.", status: 404 };
  const at = file.path.lastIndexOf("/");
  const { data, error } = await sb.storage.from(BUCKET).list(file.path.slice(0, at), { search: file.path.slice(at + 1), limit: 1 });
  if (error) throw new Error(`storage: ${error.message}`);
  if (!data?.length) return { error: "The file didn't arrive. Try again.", status: 409 };
  await rows(sb.from("conference_files").update({ ready_at: new Date().toISOString(), size: Number(data[0].metadata?.size) || file.size }).eq("id", file.id), "file ready");
  return { files: (await listFiles(sb, record.id)).map(publicFile) };
}

export async function removeFile(sb, record, fileId, { by } = {}) {
  const [file] = await rows(sb.from("conference_files").select(COLUMNS).eq("id", fileId).eq("record_id", record.id), "file");
  if (!file || (by && file.uploaded_by !== by)) return { error: "That file wasn't found.", status: 404 };
  const { error } = await sb.storage.from(BUCKET).remove([file.path]);
  if (error) throw new Error(`storage: ${error.message}`);
  await rows(sb.from("conference_files").delete().eq("id", file.id), "file");
  return { files: (await listFiles(sb, record.id)).map(publicFile) };
}

export async function fileUrl(sb, recordId, fileId) {
  const [file] = await rows(sb.from("conference_files").select(COLUMNS).eq("id", fileId).eq("record_id", recordId).not("ready_at", "is", null), "file");
  if (!file) return null;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(file.path, 300, { download: file.name });
  if (error) throw new Error(`download: ${error.message}`);
  return data.signedUrl;
}

// A headshot or logo goes to the public media bucket. What it is comes from its first bytes, never from its name.
export async function savePhoto(sb, record, file) {
  if (!file || typeof file.arrayBuffer !== "function") return { error: "Choose a picture first." };
  if (file.size > PHOTO_LIMIT) return { error: "Pictures can be up to 4 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageType(bytes);
  if (!type) return { error: "Use a JPG, PNG or WebP picture." };
  const path = `conference/${record.id}/${randomUUID()}.${type.ext}`;
  const { error } = await sb.storage.from(MEDIA).upload(path, bytes, { contentType: type.mime, cacheControl: "31536000", upsert: false });
  if (error) throw new Error(`photo: ${error.message}`);
  return { url: sb.storage.from(MEDIA).getPublicUrl(path).data.publicUrl };
}

// Every five minutes: files the database asked to delete, such as those of an erased person. A row goes only once storage has let go of its file.
export async function removeErasedFiles({ limit = 200 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const due = await rows(sb.from("file_deletions").select("id,bucket,path").order("id").limit(limit), "files to delete");
  let removed = 0;
  const problems = [];
  for (const row of due) {
    const store = sb.storage.from(row.bucket);
    let paths = [row.path];
    if (row.path.endsWith("/")) {
      const { data, error } = await store.list(row.path.slice(0, -1), { limit: 1000 });
      if (error) {
        problems.push(error.message);
        continue;
      }
      paths = (data || []).filter((f) => f.id).map((f) => row.path + f.name);
    }
    const { error } = paths.length ? await store.remove(paths) : { error: null };
    if (error) {
      problems.push(error.message);
      continue;
    }
    await rows(sb.from("file_deletions").delete().eq("id", row.id), "file deleted");
    removed += paths.length;
  }
  return problems.length ? { ok: false, error: problems[0], removed } : { ok: true, removed };
}

// Once a day: uploads that were started and never arrived.
export async function trimUploads({ now = new Date() } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const old = await rows(sb.from("conference_files").select("id,path").is("ready_at", null).lt("created_at", new Date(now.getTime() - 86_400_000).toISOString()).limit(500), "old uploads");
  if (old.length) {
    await sb.storage.from(BUCKET).remove(old.map((f) => f.path));
    await rows(sb.from("conference_files").delete().in("id", old.map((f) => f.id)), "old uploads");
  }
  return { ok: true, removed: old.length };
}
