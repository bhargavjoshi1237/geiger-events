import { FIXED_ENQUIRY_FIELDS, listedSpots, normalizeSponsorshipPage } from "../events/sponsorship.js";
import { answersSnapshot, validateFields } from "../forms/fields.js";

// Checks a sponsor's enquiry against the event's own form. Pure.

export const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const LIMITS = { text: 300, email: 254, textarea: 4000, select: 300, number: 40 };

const answer = (field, value) => {
  if (field.type === "checkbox") return value === true;
  return String(value ?? "").replace(/\r\n?/g, "\n").trim().slice(0, LIMITS[field.type] || 300);
};

// { values } ready to save, or { error }. `meta` is the event's metadata. Labels and spot names come from the event, never from the visitor.
export function enquiryInput(body, meta) {
  const page = normalizeSponsorshipPage(meta?.sponsorshipPage);
  if (!page.enabled || !page.formEnabled) return { error: "This event isn't taking sponsor enquiries.", closed: true };
  const fields = [...FIXED_ENQUIRY_FIELDS, ...page.fields.slice(0, 40)];
  const given = body?.values && typeof body.values === "object" ? body.values : {};
  const values = Object.fromEntries(fields.map((f) => [f.id, answer(f, given[f.id])]));
  const problem = validateFields(fields, values);
  if (problem) return { error: problem };
  if (!EMAIL.test(values.email)) return { error: "Enter a valid email address." };
  if (page.consent.trim() && body.consent !== true) return { error: "Please tick the box to agree before sending." };
  const spot = listedSpots({ sponsorship: meta.sponsorship, sponsorshipPage: meta.sponsorshipPage }).find((s) => s.id === String(body.spotId || ""));
  return {
    values: {
      spot_id: spot?.id || null, spot_name: spot?.name || "", company: values.company, contact_name: values.contactName, email: values.email.toLowerCase(),
      answers: answersSnapshot(page.fields.slice(0, 40), values),
    },
  };
}

// Where news about sponsors goes: the sponsor page's address, else the event's support address, else whoever made the event.
export function enquiryRecipient(meta, creator = "") {
  const page = normalizeSponsorshipPage(meta?.sponsorshipPage);
  return [page.contactEmail, meta?.payments?.supportEmail, creator].map((e) => String(e || "").trim()).find((e) => EMAIL.test(e)) || "";
}

export const answerText = (value) => (typeof value === "boolean" ? (value ? "Yes" : "No") : String(value ?? "").trim());
