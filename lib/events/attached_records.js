// Speakers and places to stay that an organizer attached to an event, in the shape the event page shows. Pure.

const text = (value) => String(value ?? "").trim();
const web = (value) => {
  const raw = text(value);
  if (!raw) return "";
  const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) ? url : "";
};
const handle = (value) => {
  const raw = text(value);
  if (!raw) return "";
  return /[/.]/.test(raw) ? web(raw) : `https://x.com/${encodeURIComponent(raw.replace(/^@/, ""))}`;
};

export function speakerCard(speaker) {
  return {
    id: speaker.id,
    name: text(speaker.name),
    line: [speaker.title, speaker.company].map(text).filter(Boolean).join(", "),
    bio: text(speaker.bio),
    photo: web(speaker.photo),
    links: [["Website", web(speaker.website)], ["LinkedIn", web(speaker.linkedin)], ["X", handle(speaker.twitter)]].filter(([, url]) => url),
  };
}

export function stayCard(stay) {
  return {
    id: stay.id,
    name: text(stay.name),
    line: [stay.kind, stay.address, stay.city].map(text).filter(Boolean).join(" · "),
    rate: Number(stay.rate) > 0 ? Number(stay.rate) : 0,
    nightly: text(stay.kind) !== "Transport",
    link: web(stay.link),
    notes: text(stay.notes),
    image: web(stay.image),
    full: stay.full === true,
  };
}

const fromRecord = {
  speaker: ({ id, name, coverUrl, config = {} }) => ({ ...config, id, name, photo: coverUrl }),
  housing: ({ id, name, status, coverUrl, config = {} }) => ({ ...config, id, name, image: coverUrl, rate: config.ratePerNight, link: config.bookingLink, full: status === "Full" }),
};

// The editor's own records in the order they were attached, for a preview the server hasn't built.
export function pickAttached(records, ids, module) {
  const byId = new Map((records || []).map((r) => [r.id, r]));
  return (Array.isArray(ids) ? ids : []).map((id) => byId.get(id)).filter((r) => r && r.status !== "Declined").map(fromRecord[module]);
}
