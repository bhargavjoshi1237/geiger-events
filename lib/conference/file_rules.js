// Limits and checks for files people send from their own pages. Pure.

export const FILE_LIMIT = 50 * 1024 * 1024;
export const PHOTO_LIMIT = 4 * 1024 * 1024;
export const FILES_PER_PERSON = 20;

export const fileName = (name) => String(name || "").split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, "").trim().slice(0, 200);

export function imageType(bytes) {
  const at = (...codes) => codes.every((c, i) => bytes[i] === c);
  if (at(0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg" };
  if (at(0x89, 0x50, 0x4e, 0x47)) return { mime: "image/png", ext: "png" };
  if (at(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return { mime: "image/webp", ext: "webp" };
  return null;
}

export const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
