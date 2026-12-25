import { FIXED_ENQUIRY_FIELDS, normalizeSponsorshipPage } from "../events/sponsorship.js";
import { validateFields } from "../forms/fields.js";
import { EMAIL } from "./enquiry.js";
import { cleanLink } from "./input.js";

// Buying a sponsorship online: what a company fills in and what it's told. Pure. The price is read by hold_sponsorship, never sent by the browser.

export const BUYER_FIELDS = [...FIXED_ENQUIRY_FIELDS, { id: "website", label: "Website", type: "text", required: false }];

// Stripe's payment page has to stay open for at least 30 minutes; the hold in hold_sponsorship lasts 35, so it outlives the page.
export const PAY_MINUTES = 31;

// Why hold_sponsorship said no.
export const HOLD_REFUSALS = {
  buyer: "Enter your company and email address.",
  closed: "This package isn't for sale any more.",
  price: "This package can't be bought online. Send the organiser a message instead.",
  taken: "Someone has just bought this package.",
  busy: "Someone else is paying for this package right now. It opens again within 35 minutes if they don't finish.",
};

const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// { buyer } for hold_sponsorship, or { error }. `meta` is the event's metadata.
export function buyerInput(body, meta) {
  const page = normalizeSponsorshipPage(meta?.sponsorshipPage);
  if (!page.enabled || !page.sellOnline) return { error: HOLD_REFUSALS.closed, closed: true };
  const given = body?.values && typeof body.values === "object" ? body.values : {};
  const values = { company: text(given.company, 300), contactName: text(given.contactName, 300), email: text(given.email, 254).toLowerCase(), website: text(given.website, 500) };
  const problem = validateFields(BUYER_FIELDS, values);
  if (problem) return { error: problem };
  if (!EMAIL.test(values.email)) return { error: "Enter a valid email address." };
  const website = cleanLink(values.website);
  if (values.website && !website) return { error: "Enter your website as a full address, like https://example.com." };
  if (page.consent.trim() && body.consent !== true) return { error: "Please tick the box to agree before paying." };
  return { buyer: { ...values, website: website.slice(0, 500), replaces: text(body.replaces, 40) } };
}
