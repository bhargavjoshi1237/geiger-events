// What a speaker still has to send. Pure, shared by their own page and the team's screens.

const has = (v) => Boolean(String(v ?? "").trim());

export const SPEAKER_TASKS = [
  { key: "reply", label: "Confirm", done: (r) => r.status === "Confirmed" },
  { key: "bio", label: "Bio", done: (r) => has(r.config?.bio) },
  { key: "photo", label: "Photo", done: (r) => has(r.coverUrl ?? r.cover_url) },
  { key: "slides", label: "Slides", done: (r, files) => files.some((f) => f.purpose === "slides") },
  { key: "av", label: "Stage needs", done: (r) => has(r.config?.avNeeds) || r.config?.avNone === true },
  { key: "availability", label: "Availability", done: (r) => has(r.config?.availability) || r.config?.anyTime === true },
];

export const speakerTasks = (record, files = []) => SPEAKER_TASKS.map(({ key, label, done }) => ({ key, label, done: done(record, files.filter((f) => f.ready_at !== null)) }));

// Where a speaker stands, in one word for a list. `today` is YYYY-MM-DD.
export function speakerProgress({ record, link, files = [], today }) {
  const tasks = speakerTasks(record, files);
  const done = tasks.filter((t) => t.done).length;
  const deadline = record.config?.deadline || "";
  const state = record.status === "Declined" ? "Declined" : done === tasks.length ? "Done" : deadline && today > deadline ? "Overdue" : link?.revoked_at ? "Link off" : done > (record.status === "Confirmed" ? 1 : 0) || link?.opened_at ? "In progress" : link?.sent_at ? "Sent" : "Not sent";
  return { tasks, done, total: tasks.length, state };
}
