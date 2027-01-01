import { c, options } from "../control/catalog/builders.js";
import { EVENT_SETTINGS } from "../control/catalog/index.js";
import { settingFields, settingShape } from "../control/settings_engine.js";
import { MAX_BADGE } from "../events/ticket_badge.js";
import { DISPLAY_GROUPS } from "./display_groups.js";

// Everything the assistant can change by settings group. Control's catalog supplies most of it; tickets and custom questions are described here.

const OWN = [
  ...DISPLAY_GROUPS,
  {
    id: "event.tickets",
    key: "tickets",
    shape: "list",
    title: "Tickets",
    description: "Ticket types with their price and how many are for sale.",
    panels: [{ fields: [c("name", "Name", "text", { max: 120 }), c("price", "Price", "price"), c("qty", "Quantity", "qty"), c("description", "Description", "textarea", { max: 1000 }), c("badge", "Badge", "text", { max: MAX_BADGE })] }],
  },
  {
    id: "event.questions",
    key: "questions",
    shape: "list",
    itemIdPrefix: "q",
    itemDefaults: { label: "", type: "short", required: false },
    title: "Custom questions",
    description: "Questions buyers answer when they register. Name and email are always asked, so never add those.",
    panels: [
      {
        fields: [
          c("label", "Question", "text"),
          c("type", "Answer", "select", { options: options([{ value: "short", label: "Short text" }, { value: "long", label: "Long text" }, { value: "number", label: "Number" }, { value: "checkbox", label: "Tick box" }]) }),
          c("required", "Must be answered", "switch"),
        ],
      },
    ],
  },
];

// Where a group is edited, the item fields an added row must have, the ticket feature that has to be on for it to count,
// and words people use that its own text doesn't. Groups missing here aren't offered.
const ABOUT = {
  "event.tickets": { section: "tickets", required: ["name", "price", "qty"], words: "price prices cost admission entry quantity free paid tier vip badge label popular selling fast" },
  "event.questions": { section: "questions", required: ["label"], words: "form fields ask registration attendees information" },
  "event.description": { section: "description", words: "about text copy details" },
  "event.highlights": { section: "highlights", required: ["title"], words: "features benefits included" },
  "event.faq": { section: "faq", required: ["q", "a"], words: "questions answers help" },
  "event.videos": { section: "video", required: ["title", "url"], words: "youtube recording watch trailer" },
  "event.sectionNotes": { section: "notes", required: ["target", "text"], words: "notice message page" },
  "event.schedule": { section: "schedule", required: ["title"], words: "agenda programme program timetable sessions lineup running order" },
  "event.guests": { section: "guests", required: ["name"], words: "speakers performers artists lineup panel hosts fighters people" },
  "event.alerts": { section: "alerts", required: ["trigger"], words: "notify notification email team" },
  "event.guestsDisplay": { section: "guests", words: "speakers performers artists photos pictures faces round circle square bigger row columns crop" },
  "event.galleryDisplay": { section: "cover", words: "photos pictures slideshow carousel slides" },
  "event.highlightsDisplay": { section: "highlights", words: "show more first fewer" },
  "event.faqDisplay": { section: "faq", words: "questions show more first fewer" },
  "event.locationDisplay": { section: "map", words: "map beside width" },
  "event.scheduleDisplay": { section: "schedule", words: "agenda timeline columns sessions show more first fewer" },
  "event.offerings": { section: "offerings", description: "Choices buyers make at checkout, such as a meal or a shirt size. Each option has its own price.", required: ["name", "options"], words: "meal choice shirt size menu extras options" },
  "event.rsvp": { section: "rsvp", words: "waitlist plus ones responses deadline approval guest list" },
  "event.regSettings": { section: "regsettings", words: "approve approval remaining counter left" },
  "event.ticketRules": { section: "ticketrules", words: "features turn on" },
  "event.earlybird": { section: "ticketrules", feature: "earlybird", words: "early bird discount cheaper before" },
  "event.donation": { section: "ticketrules", feature: "donation", words: "charity give fundraising" },
  "event.groupPurchase": { section: "ticketrules", feature: "groupPurchase", words: "groups bulk discount teams" },
  "event.discountSettings": { section: "ticketrules", words: "promo codes coupon" },
  "event.payments": { section: "payments", words: "stripe card currency pounds euros dollars" },
  "event.express": { section: "express", words: "fast quick checkout" },
  "event.purchaseDisclaimer": { section: "purchasedisclaimer", words: "terms refund policy waiver agree conditions" },
  "event.disclaimer": { section: "disclaimer", words: "terms notice vat fees" },
  "event.ctas": { section: "ctas", description: "The words on the buy button, and extra buttons under it that go somewhere else.", words: "button buttons label register buy extra second link website whatsapp call" },
  "event.ticketSelection": { section: "ticketselection", words: "seat plan price booking" },
  "event.seating": { section: "seating", words: "seats seat map hold" },
  "event.expo": { section: "tickets", words: "booths stands exhibitors" },
  "event.slotBooking": { section: "slots", words: "time slots timed entry" },
  "event.packages": { section: "tickets", words: "vip hospitality" },
  "event.packagesPage": { section: "tickets", words: "vip hospitality enquiry" },
  "event.sponsorshipPage": { section: "sponsors", words: "sponsor prospectus partners" },
  "event.sponsorsDisplay": { section: "sponsors", words: "sponsor logos partners strip" },
  "event.seo": { section: "seo", words: "google search social share meta" },
  "event.embed": { section: "url", words: "widget website" },
  "event.hybrid": { section: "hybrid", words: "stream online zoom youtube link virtual" },
  "event.recurring": { section: "location", words: "repeat weekly series" },
  "event.location": { section: "location", words: "doors end time finish room floor multi-day" },
  "event.map": { section: "map", words: "parking transport train bus travel directions" },
  "event.timezoneSettings": { section: "timezone", words: "clock 12 24 hour format am pm date style weekday day first hide time end doors" },
  "event.sectionTitles": { section: "design", words: "rename heading section name" },
  "event.dietaryRequests": { section: "guidelines", words: "food allergy accessibility" },
  "event.dietaryInquiry": { section: "guidelines", words: "food allergy accessibility" },
  "event.checkin": { section: "checkinoptions", words: "scan qr entry door" },
  "event.checkinDoorKiosk": { section: "checkinoptions", words: "on-site walk in nfc" },
  "event.badge": { section: "checkinoptions", words: "name badge pass print lanyard" },
};

// The section note belongs to the whole schedule, extra alert addresses are private, the workspace time zone isn't this event's, and the page doesn't turn times into a visitor's own yet.
const HIDDEN = new Set(["event.schedule.sectionNote", "event.alerts.extraEmails", "event.timezoneSettings.default", "event.timezoneSettings.localTz"]);
// The assistant may write these but only ever reads whether they are set.
const PRIVATE = new Set(["event.hybrid.joinLink"]);
const EXTRA_FIELDS = {
  "event.ctas": [c("items", "Extra buttons", "links")],
  "event.guests": [c("focusY", "Photo focus", "number", { min: 0, max: 100 }), c("zoom", "Photo zoom", "number", { min: 1, max: 3 })],
  "event.offerings": [c("selectionType", "How many they pick", "select", { options: options([{ value: "single", label: "One" }, { value: "multiple", label: "Several" }]) }), c("options", "Options", "choices")],
};
const TYPES = {
  "event.schedule.time": "clock",
  "event.earlybird.amount": "money",
  "event.donation.minAmount": "money",
  "event.donation.suggestedAmounts": "amounts",
  "event.recurring.days": "days",
};
// The dashboard's starting numbers are examples, so they are never saved as if someone had chosen them.
const EXAMPLES = {
  "event.hybrid": ["inPerson", "online"],
  "event.earlybird": ["percent", "amount"],
  "event.groupPurchase": ["minSeats", "discountPercent"],
  "event.donation": ["suggestedAmounts", "minAmount"],
};
const NOT_OFFERED = new Set(["readonly", "audience", "access"]);

function fieldsOf(descriptor) {
  return settingFields(descriptor)
    .filter((field) => !NOT_OFFERED.has(field.type) && !HIDDEN.has(`${descriptor.id}.${field.key}`))
    .concat(EXTRA_FIELDS[descriptor.id] || [])
    .map((field) => {
      const id = `${descriptor.id}.${field.key}`;
      const type = TYPES[id] || (field.placeholder === "YYYY-MM-DDTHH:MM" ? "moment" : field.type);
      return { ...field, type, private: field.type === "email" || PRIVATE.has(id) };
    });
}

// The settings engine checks list items by its own types, and a time arrives there already checked.
const forEngine = (field) => (field.type === "clock" ? { ...field, type: "text" } : field);

// What is stored for a group. Most have a settings key of their own.
export const storedOf = (group, row) => (group.read ? group.read(row) : row.metadata?.[group.key]);

function describe(descriptor) {
  const fields = fieldsOf(descriptor);
  const defaults = Array.isArray(descriptor.defaults) ? [] : Object.fromEntries(Object.entries(descriptor.defaults || {}).filter(([key]) => !EXAMPLES[descriptor.id]?.includes(key)));
  return {
    id: descriptor.id,
    key: descriptor.key,
    title: descriptor.title,
    description: descriptor.description,
    shape: settingShape(descriptor),
    read: descriptor.read,
    edits: descriptor.edits,
    empty: descriptor.empty,
    required: [],
    ...ABOUT[descriptor.id],
    fields,
    engine: { ...descriptor, defaults, panels: [{ fields: fields.map(forEngine) }] },
  };
}

export const GROUPS = [...OWN, ...EVENT_SETTINGS].filter((descriptor) => ABOUT[descriptor.id]).map(describe);

const BY_ID = new Map(GROUPS.map((group) => [group.id, group]));

export const findGroup = (id) => BY_ID.get(id) || BY_ID.get(`event.${id}`) || null;
export const LISTS = GROUPS.filter((group) => group.shape === "list");
