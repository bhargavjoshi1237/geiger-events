// Who has earned a certificate, and what it says. Pure.

export const CERTIFICATE_RULES = [
  { value: "event", label: "Everyone checked in to the event" },
  { value: "any", label: "Checked in to at least one of the chosen sessions" },
  { value: "all", label: "Checked in to every chosen session" },
  { value: "hours", label: "Enough credit hours from sessions" },
];

const number = (v) => (Number(v) > 0 ? Number(v) : 0);
const round = (n) => Math.round(n * 100) / 100;

// `people` come from check-in: { email, name, sessions: [id] }. `sessions` are this event's agenda records.
export function earned(template, people, sessions) {
  const c = template?.config || {};
  const rule = c.rule || "event";
  const hoursOf = new Map((sessions || []).map((s) => [s.id, number(s.config?.creditHours)]));
  const chosen = (Array.isArray(c.sessionIds) ? c.sessionIds : []).filter((id) => hoursOf.has(id));
  if ((rule === "any" || rule === "all") && !chosen.length) return [];
  return (people || []).map((p) => {
    const went = (p.sessions || []).filter((id) => hoursOf.has(id));
    const counted = chosen.length ? went.filter((id) => chosen.includes(id)) : went;
    const total = round(counted.reduce((sum, id) => sum + hoursOf.get(id), 0));
    const ok = rule === "event" || (rule === "any" && counted.length > 0) || (rule === "all" && chosen.every((id) => went.includes(id))) || (rule === "hours" && total > 0 && total >= number(c.minHours));
    return ok ? { email: p.email, name: p.name || p.email, hours: rule === "hours" ? total : number(c.creditHours) } : null;
  }).filter(Boolean);
}

export const ruleSentence = (config, sessionCount) => {
  const rule = config?.rule || "event";
  if (rule === "hours") return `People who collected ${number(config?.minHours) || "any"} credit hours or more`;
  if (rule === "event") return "Everyone checked in to the event";
  return `People checked in to ${rule === "all" ? "all" : "at least one"} of ${sessionCount} chosen ${sessionCount === 1 ? "session" : "sessions"}`;
};

// The blocks of the PDF, in the shape the document renderer takes.
export function certificateBlocks({ title, holder, body, hours, accreditingBody, eventName, eventWhen, issuedAt, code, url }) {
  const day = new Date(issuedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const line = (text, extra = {}) => ({ kind: "text", text, size: 12, align: "center", ...extra });
  return [
    { kind: "spacer", height: 12 },
    { kind: "heading", text: title, level: 1, align: "center" },
    { kind: "spacer", height: 6 },
    line("This certifies that", { muted: true }),
    line(holder, { size: 26, bold: true }),
    line(["took part in", eventName].join(" "), { size: 14 }),
    ...(eventWhen ? [line(eventWhen, { muted: true })] : []),
    ...(body ? [{ kind: "spacer", height: 3 }, line(body)] : []),
    ...(hours > 0 ? [line(`${hours} credit ${hours === 1 ? "hour" : "hours"}${accreditingBody ? `, accredited by ${accreditingBody}` : ""}`, { bold: true })] : accreditingBody ? [line(`Accredited by ${accreditingBody}`)] : []),
    { kind: "spacer", height: 6 },
    { kind: "qr", value: url, size: 24, caption: `Issued ${day}. Check it with code ${code}`, align: "center" },
  ];
}
