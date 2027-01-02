import { SCREENS } from "../ai_builder/sections.js";
import { designOptions, designText } from "./design.js";
import { phoneOptions } from "./phone.js";
import { MAX_TEXT, cutText } from "./event_text.js";
import { GROUPS } from "./groups.js";
import { languageText } from "./languages.js";
import { withLibrary } from "./library.js";
import { groupOrRefuse, groupText } from "./settings.js";

// Finds the settings behind plain words, so the assistant never needs the whole catalog at once.

const MOST = 4;
const DESIGN_WORDS = "page design look style theme layout colour color accent font background dark light template sections order hide show button corners phone phones mobile title size heading cover align alignment bold italic weight letter capital hide banner header footer menu bar button spacing space gap shadow border width tagline countdown share icon host weather map fold";
// What the person changes by hand, on the screen named by its key. Some of it the assistant can do as well.
const BY_HAND = {
  cover: "cover image photo picture banner poster media gallery upload",
  visibility: "visibility private unlisted public password access hidden listed event wall sign in",
  url: "event link address url slug",
  seating: "seat map plan sections seats",
  releases: "batched releases waves",
  purchasables: "add-ons addons merchandise merch parking extras stock",
  sponsors: "sponsors sponsor spots logos",
  slots: "time slots",
  infographics: "infographics charts numbers",
  communication: "email message template confirmation",
  discounts: "discount code codes promo coupon",
  questions: "registration form attach",
  video: "videos recording watch online replay",
  stays: "hotel hotels housing accommodation stay travel",
  team: "co-host cohost co-hosts admin team helper invite",
};
const LANGUAGE_WORDS = "language languages translate translation translated localization bilingual english spanish french german italian portuguese dutch japanese";

const ALSO = { cover: "a picture the person attached goes here with place_picture. Videos, cutting a picture and taking one out of the gallery are theirs to do." };

const STOP = new Set(["the", "a", "an", "to", "for", "of", "and", "or", "on", "in", "my", "event", "setting", "settings", "change", "set", "add", "make", "page", "how", "are", "is"]);
const stem = (word) => (word.length > 3 ? word.replace(/(ing|es|s)$/, "") : word);
const wordsOf = (text) => String(text || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && !STOP.has(word)).map(stem);

const begins = (a, b) => b.length > 3 && a.startsWith(b);
const has = (words, wanted) => words.some((word) => word === wanted || begins(word, wanted) || begins(wanted, word));

// A word in a group's name or its everyday words counts for more than one in a field.
function score(wanted, strong, weak) {
  return wanted.reduce((sum, word) => sum + (has(strong, word) ? 3 : has(weak, word) ? 1 : 0), 0);
}

const INDEX = GROUPS.map((group) => ({
  group,
  strong: wordsOf(`${group.title} ${group.key} ${group.words}`),
  weak: wordsOf(`${group.description} ${group.fields.map((field) => `${field.key} ${field.label}`).join(" ")}`),
}));

export function findSettings(row, search, library) {
  const wanted = [...new Set(wordsOf(search))];
  const found = INDEX.map((entry) => ({ ...entry, points: score(wanted, entry.strong, entry.weak) })).filter((entry) => entry.points).sort((a, b) => b.points - a.points);
  const design = score(wanted, wordsOf(DESIGN_WORDS), []);
  const best = found[0]?.points || 0;
  // When the words are about the page's look, a group that only shares one of them is noise.
  const enough = Math.max(1, best / 2, design >= best ? design / 2 : 0);
  const shown = found.filter((entry) => entry.points >= enough).slice(0, MOST);
  const byHand = SCREENS.filter((screen) => BY_HAND[screen.key] && score(wanted, wordsOf(BY_HAND[screen.key]), []) >= Math.max(3, best)).slice(0, 2);

  const parts = [
    ...(design && design >= best ? [`${designOptions()}\n${phoneOptions()}\n  Now: ${designText(row)}`] : []),
    ...(score(wanted, wordsOf(LANGUAGE_WORDS), []) ? [languageText(row)] : []),
    ...shown.map(({ group }) => groupText(withLibrary(group, library), row, { max: 120 })),
    ...byHand.map((screen) => `${screen.label}: ${ALSO[screen.key] || "only the person can change this."} Use open_screen with section "${screen.key}".`),
  ];
  const others = found.filter((entry) => !shown.includes(entry)).slice(0, 8).map(({ group }) => group.id);
  if (others.length && parts.length) parts.push(`Also related: ${others.join(", ")}.`);
  if (!parts.length) parts.push(`Nothing matches "${search}". The groups are: ${GROUPS.map((group) => `${group.id} (${group.title})`).join(", ")}.`);
  return cutText(parts.join("\n\n"));
}

const LANGUAGES = "event.languages";

export function readSettings(row, ids, offset = 0, library) {
  const each = Math.floor(9000 / ids.length);
  const budget = Math.floor((MAX_TEXT - 200) / ids.length) - 250;
  const nameOf = (id) => (id === "design" ? id : [LANGUAGES, "languages"].includes(id) ? LANGUAGES : groupOrRefuse(id).id);
  const read = (id) => {
    if (id === "design") return `Page design: ${designText(row)}`;
    if (id === LANGUAGES) return languageText(row, { max: 600, whole: true });
    return groupText(withLibrary(groupOrRefuse(id), library), row, { max: Math.max(400, each), whole: true, budget, offset });
  };
  return cutText([...new Set(ids.map(nameOf))]
    .map(read)
    .join("\n\n"), "The rest didn't fit. Ask for fewer groups.");
}
