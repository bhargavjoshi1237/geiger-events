import { createHash } from "node:crypto";

import { nameOf } from "../ai_builder/look.js";
import { SCREENS } from "../ai_builder/sections.js";
import { EVENT_TYPES } from "../control/event_fields.js";
import { BLOCKS_SCHEMA } from "./blocks.js";
import { optionsOf } from "./design.js";
import { LISTS } from "./groups.js";
import { INSTRUCTIONS } from "./instructions.js";
import { PHONE_SCHEMA } from "./phone.js";
import { LANGUAGE_NAMES } from "./languages.js";
import { LOOK_SCHEMA } from "./look.js";
import { PICTURE_SCHEMA } from "./place_picture.js";
import { SIZES_SCHEMA } from "./sizes.js";

// Every tool the assistant has. The server runs the first set; the page runs the ones that need the person or the screen.
// Written for a small, fast model: short, exact, and each says when to use it.

const text = (description, extra = {}) => ({ type: "string", description, ...extra });
const choice = (values, description) => ({ type: "string", enum: values, description });
const listOf = (items, description, extra = {}) => ({ type: "array", items, description, ...extra });
const object = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const listFields = LISTS.map((group) => `${group.id}: ${group.fields.map((field) => (group.required.includes(field.key) ? `${field.key}*` : field.key)).join(", ")}`).join(". ");
const sectionList = (description) => listOf({ type: "string", enum: optionsOf("sections") }, description);
const PARTS = [...new Set(SCREENS.map((screen) => screen.part).filter(Boolean))].map(nameOf);
const WHICH_SCREEN = choice(["phone", "computer"], "Which one. The one they have open if left out.");

export const SERVER_TOOLS = [
  {
    name: "read_event",
    description: "Read the event being built: its details, lists with item ids, changed settings and what is still missing. Use it before your first edit and whenever a note says the event changed. Give eventId to read another event as reference.",
    input_schema: object({ eventId: text("Another event's id from list_events. Leave out for the event being built.") }),
  },
  {
    name: "list_events",
    description: "List the project's events, newest first, with their ids. Use it when the person mentions another event.",
    input_schema: object({ search: text("Part of the event's name.", { maxLength: 100 }) }),
  },
  {
    name: "find_settings",
    description: "Find settings by plain words, such as \"early bird\", \"parking\" or \"page colours\". Gives each group's id, fields, allowed values and what they are now. Use it before update_settings or update_design unless you already know the fields.",
    input_schema: object({ search: text("One topic in a few words.", { maxLength: 100 }) }, ["search"]),
  },
  {
    name: "read_settings",
    description: "Read settings groups or lists in full by id. Use it before rewriting long text such as event.description.",
    input_schema: object({
      ids: listOf({ type: "string" }, "Group ids such as event.faq, or design.", { minItems: 1, maxItems: 6 }),
      offset: { type: "integer", description: "How many items to skip in a long list, when an answer says there are more." },
    }, ["ids"]),
  },
  {
    name: "read_link",
    description: "Read a public web page as text. Only for a link the person gave you.",
    input_schema: object({ url: text("The full address, exactly as the person gave it.", { maxLength: 500 }) }, ["url"]),
  },
  {
    name: "read_colours",
    description: "Read the main colours of the event's cover picture or logo, with page backgrounds and button colours that suit it. Use it before choosing colours to match the event.",
    input_schema: object({ picture: choice(["cover", "logo"], "Which picture. The cover if left out.") }),
  },
  {
    name: "update_basics",
    description: "Change the event's name, format, date, start time, time zone, place, capacity, organizer or summary. Send only what changes. Use it for facts the person gave, never for guesses.",
    input_schema: object({
      name: text("Event name."),
      type: choice(EVENT_TYPES, "Format."),
      date: text("YYYY-MM-DD."),
      time: text("Start time only, HH:MM in 24 hours. The end time is ends in event.location."),
      timezone: text("Area/City, such as Europe/London."),
      venue: text("Venue name."),
      address: text("Street address."),
      city: text("City."),
      capacity: { type: "integer", description: "Most people allowed. 0 means no limit." },
      organizer: text("Who runs it."),
      summary: text("One or two lines for listings and social previews."),
    }),
  },
  {
    name: "update_list",
    description: `Add, change or remove items in a list. Items you don't mention stay as they are. Put every edit to one list in one call. Fields per list, * needed when adding: ${listFields}. Ticket price 0 means free and qty 0 means unlimited.`,
    input_schema: object(
      {
        id: choice(LISTS.map((group) => group.id), "Which list."),
        add: listOf({ type: "object" }, "New items, without an id.", { maxItems: 40 }),
        change: listOf({ type: "object" }, "Items to change: the id plus only the fields that change.", { maxItems: 40 }),
        remove: listOf({ type: "string" }, "Ids of items to take away.", { maxItems: 100 }),
        order: listOf({ type: "string" }, "Ids in the order to show them. Only when the order should change.", { maxItems: 200 }),
      },
      ["id"],
    ),
  },
  {
    name: "update_settings",
    description: "Change one settings group that isn't a list, such as event.description, event.location (room, doorsOpen, ends) or event.regSettings. Send only the fields that change.",
    input_schema: object({ id: text("Group id from find_settings."), values: { type: "object", description: "Field names and their new values." } }, ["id", "values"]),
  },
  {
    name: "update_design",
    description: "Change how the event page looks, on computers and phones alike. Send only what changes. find_settings with \"page design\" explains each layout.",
    input_schema: object({
      layout: choice(optionsOf("layouts"), "How the page is arranged."),
      look: choice(optionsOf("looks"), "A whole set of colours, fonts and shapes."),
      base: choice(optionsOf("bases"), "Plain light or plain dark page."),
      background: text("Page colour as hex, such as #2a1215. Text colours follow it."),
      accent: text("Button and highlight colour as hex, such as #0ea5e9."),
      heading_font: choice(optionsOf("fonts"), "Font for headings."),
      body_font: choice(optionsOf("fonts"), "Font for text."),
      text_sizes: SIZES_SCHEMA,
      ...LOOK_SCHEMA,
      tagline: text("Line under the event title. Empty removes it.", { maxLength: 200 }),
      corners: choice(optionsOf("corners"), "Corner shape."),
      buttons: choice(optionsOf("buttons"), "Button style."),
      show: sectionList("Page sections to show."),
      hide: sectionList("Page sections to hide."),
      order: sectionList("Page sections from first to last. Ones left out follow in their present order."),
    }),
  },
  {
    name: "save_version",
    description: "Keep the event as it is right now as a version. Only when the person asked for a version. Gives back its number.",
    input_schema: object({ name: text("What they want it called, or a few words that say what it is.", { maxLength: 80 }) }, ["name"]),
  },
  {
    name: "update_phone",
    description: "Change how the event page looks on phones only. The computer page stays as it is. Use it when the person speaks about phones or mobile, or a note says they are looking at the phone page. Send only what changes.",
    input_schema: object(PHONE_SCHEMA),
  },
  {
    name: "update_blocks",
    description: "Add, change, move or take away extra parts of the page: a heading, text, picture, buttons, video, line or space, each after a section you name. Use it for anything the page has no section for. Words that belong in a section, such as a question or a session, go there instead.",
    input_schema: object(BLOCKS_SCHEMA),
  },
  {
    name: "place_picture",
    description: "Put a picture the person attached, or wrote the address of, on the page: as the cover, logo or page background, in the gallery, on a guest or session, or between the sections. One call for each picture. It gets public once the event is, so only use pictures meant for the page, never a screenshot sent to show you something.",
    input_schema: object(PICTURE_SCHEMA, ["place"]),
  },
  {
    name: "translate_page",
    description: "Put the event page in another language. Headings and buttons are translated already; checkout and emails stay in English. Read event.languages first for the texts and ids. When you change a translated text, translate it again.",
    input_schema: object(
      {
        language: choice(LANGUAGE_NAMES, "Which language."),
        name: text("Translated name."),
        summary: text("Translated summary."),
        description: text("The whole description translated, formatted the same."),
        items: listOf({ type: "object" }, "Translated items: list, id, and q and a for faq, title and description for schedule, title and detail for highlights.", { maxItems: 200 }),
        written: { type: "boolean", description: "True if the event itself is written in it. Send no texts then." },
        remove: { type: "boolean", description: "True takes it off the page." },
      },
      ["language"],
    ),
  },
];

export const PAGE_TOOLS = [
  {
    name: "ask_options",
    description: "Ask the person one question with 2 to 6 choices. Use it when you need a fact or decision only they have. They can always type their own answer or skip, so never add Other or Skip. Choices are real options from this app or likely answers.",
    input_schema: object(
      {
        question: text("One short question.", { maxLength: 200 }),
        options: listOf(
          object({ label: text("The choice in a few words.", { maxLength: 60 }), detail: text("What it means, if the label isn't enough.", { maxLength: 120 }), colour: text("Hex colour shown beside the choice. Only when the choice is a colour."), recommended: { type: "boolean", description: "True for at most one." } }, ["label"]),
          "The choices.",
          { minItems: 2, maxItems: 6 },
        ),
        multiple: { type: "boolean", description: "True when several can be right." },
      },
      ["question", "options"],
    ),
  },
  {
    name: "open_screen",
    description: "Open an editor screen for the person, and tell them in your reply what to do there. Use it for things you can't change yourself, such as the cover picture, or when they want to edit by hand.",
    input_schema: object({ section: choice(SCREENS.map((screen) => screen.key), "Which screen.") }, ["section"]),
  },
  {
    name: "show_section",
    description: "Scroll the preview to a part of the page, so the person sees what you changed.",
    input_schema: object({ section: choice(SCREENS.filter((screen) => screen.part).map((screen) => screen.key), "Which part.") }, ["section"]),
  },
  {
    name: "look_at_page",
    description: "Measure the page in the preview: exact sizes, how many lines each text takes, and what is cut off or uneven. Use it before you change how something looks, and again afterwards to check.",
    input_schema: object({ screen: WHICH_SCREEN, section: choice(PARTS, "Which part to look at closely. The top if left out.") }),
  },
  {
    name: "take_pictures",
    description: "Take pictures of parts of the page in the preview and see them yourself, just as visitors do. Use it to judge colours, photos, spacing and balance, which look_at_page can't tell you. Ask for every part you need in one call. You get 5 pictures for each message from the person.",
    input_schema: object({ screen: WHICH_SCREEN, sections: listOf({ type: "string", enum: PARTS }, "Which parts, one picture each.", { minItems: 1, maxItems: 5 }) }, ["sections"]),
  },
  {
    name: "offer_version",
    description: "Offer to keep the event as it is now as a version the person can go back to. Use it before a big change, such as a new look or many edits at once, and when they want to try something out. They save it with one click. If they asked for a version themselves, use save_version.",
    input_schema: object({ name: text("What to call it, in a few words.", { maxLength: 80 }), reason: text("Why now, in one short sentence.", { maxLength: 160 }) }, ["name", "reason"]),
  },
  {
    name: "offer_publish",
    description: "Show the publish checklist and button. Use it once the event has a date, a place and tickets, or when the person asks to publish. Only the person can publish.",
    input_schema: object({}),
  },
];

export const TOOLS = [...SERVER_TOOLS, ...PAGE_TOOLS];

// Changes whenever the instructions or a tool change, so an old conversation isn't continued with new rules.
export const VERSION = createHash("sha256").update(INSTRUCTIONS).update(JSON.stringify(TOOLS)).digest("hex").slice(0, 12);
