// What people may write on their own pages. Pure: anything not named here is dropped, so a page can't change a status, a price or another field.

const line = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const block = (v, max = 4000) => String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const UNSAFE = /^\s*(javascript|data|vbscript|file|blob):/i;

export function cleanLink(value) {
  const raw = line(value, 500);
  if (!raw || UNSAFE.test(raw)) return "";
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return /\./.test(new URL(url).hostname) ? url : "";
  } catch {
    return "";
  }
}

function pick(body, shape) {
  const out = {};
  for (const [key, clean] of Object.entries(shape)) if (body && Object.hasOwn(body, key)) out[key] = clean(body[key]);
  return out;
}

const list = (max, clean) => (v) => (Array.isArray(v) ? v : []).slice(0, max).map(clean).filter(Boolean);

export const SPEAKER_FIELDS = {
  title: line, company: line, phone: (v) => line(v, 60), bio: (v) => block(v), twitter: (v) => line(v, 100), linkedin: cleanLink, website: cleanLink,
  topics: list(12, (t) => line(t, 60)), avNeeds: (v) => block(v, 2000), availability: (v) => block(v, 2000),
};
export const speakerInput = (body) => pick(body, SPEAKER_FIELDS);

const resource = (r) => {
  const url = cleanLink(r?.url);
  return url ? { label: line(r?.label, 100) || url.replace(/^https?:\/\//, "").slice(0, 80), url } : null;
};
export const PARTNER_FIELDS = {
  description: (v) => block(v, 2000), website: cleanLink, contactName: line, contactPhone: (v) => line(v, 60),
  resources: list(12, resource), reps: list(12, (r) => line(r, 100)), ctaLabel: (v) => line(v, 40), ctaUrl: cleanLink, videoUrl: cleanLink,
};
export const partnerInput = (body) => pick(body, PARTNER_FIELDS);

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
export const PAPER_FORMATS = ["Talk", "Workshop", "Panel"];

// A talk proposal from the public form: { values } or { error, field }.
export function paperInput(body, { tracks = [] } = {}) {
  const values = {
    title: line(body?.title), abstract: block(body?.abstract, 6000), authorName: line(body?.authorName), email: line(body?.email, 254).toLowerCase(), company: line(body?.company),
    bio: block(body?.bio, 3000), track: line(body?.track, 100), format: PAPER_FORMATS.includes(body?.format) ? body.format : "Talk", links: list(5, cleanLink)(body?.links),
  };
  if (!values.title) return { error: "Give your talk a title.", field: "title" };
  if (values.abstract.length < 40) return { error: "Tell the reviewers more about the talk, at least a couple of sentences.", field: "abstract" };
  if (!values.authorName) return { error: "Enter your name.", field: "authorName" };
  if (!EMAIL.test(values.email)) return { error: "Enter a valid email address.", field: "email" };
  if (tracks.length && !tracks.includes(values.track)) return { error: "Choose a track.", field: "track" };
  return { values };
}

// Someone the team asks to review talks: { values } or { error, field }.
export function reviewerInput(body) {
  const values = { name: line(body?.name), email: line(body?.email, 254).toLowerCase() };
  if (!values.name) return { error: "Enter the reviewer's name.", field: "name" };
  if (!EMAIL.test(values.email)) return { error: "Enter a valid email address.", field: "email" };
  return { values };
}

// A reviewer's verdict on one talk: { values } or { error }.
export function reviewInput(body) {
  const score = Number(body?.score);
  if (![1, 2, 3, 4, 5].includes(score)) return { error: "Choose a score from 1 to 5." };
  return { values: { score, comment: block(body?.comment, 4000) } };
}

// A visitor sharing their details with a stand: { name, contact } or { error }.
export function leadInput(body) {
  const name = line(body?.name);
  const email = line(body?.email, 254).toLowerCase();
  if (!name) return { error: "Enter your name." };
  if (!EMAIL.test(email)) return { error: "Enter a valid email address." };
  return { name, contact: { email, ...(line(body?.company) ? { company: line(body.company) } : {}), ...(line(body?.phone, 60) ? { phone: line(body.phone, 60) } : {}), ...(block(body?.message, 1000) ? { notes: block(body.message, 1000) } : {}) } };
}
