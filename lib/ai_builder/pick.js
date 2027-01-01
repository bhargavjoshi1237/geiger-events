import { nameOf, quote, sectionsOf, textLine, textsIn, topEnds, troubles, unevenRows } from "./look.js";
import { SCREENS, editorFor, findScreen } from "./sections.js";

// A part of the page the person points at: which one they mean, and what the assistant is told about it.

// Nobody means half of one of these.
const WHOLE = "a,button,label,summary,h1,h2,h3,h4,h5,h6,[role=button],[role=tab],[role=radio],[role=checkbox]";
const TINY = 14;
const SAME = 4;
const MOST_TEXTS = 10;
const MOST_NAME = 36;
const UNREADABLE = "iframe,canvas,video";

export function sectionAt(target, parts) {
  let el = target?.closest?.("[id]");
  while (el && !parts.has(el.id)) el = el.parentElement?.closest("[id]") ?? null;
  return el ?? null;
}

const sameBox = (a, b) => {
  const [one, two] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
  return ["left", "top", "right", "bottom"].every((side) => Math.abs(one[side] - two[side]) <= SAME);
};

// The button, text or card under the pointer, or the whole section between them. Null where there is nothing to point at.
export function componentAt(target, section, parts) {
  if (!target) return null;
  const doc = target.ownerDocument;
  const view = doc.defaultView;
  const end = section ?? doc.body;
  const inside = (el) => Boolean(el) && el !== end && end.contains(el);
  if (!inside(target)) return section;
  const whole = target.closest(WHOLE);
  let el = inside(whole) ? whole : target;
  const partOfLine = () => {
    const { width, height } = el.getBoundingClientRect();
    return el.closest("svg") || width < TINY || height < TINY || /^(inline|contents)$/.test(view.getComputedStyle(el).display);
  };
  while (inside(el.parentElement) && partOfLine()) el = el.parentElement;
  while (inside(el.parentElement) && sameBox(el, el.parentElement)) el = el.parentElement;
  if (section) return sameBox(el, section) ? section : el;
  // Outside the sections, what holds one of them is the page itself.
  return [...parts].some(([id, type]) => type !== "top" && doc.getElementById(id)?.offsetHeight && el.contains(doc.getElementById(id))) ? null : el;
}

// The outermost element that keeps its place on the screen, if this is in one.
export function fixedAround(el) {
  let found = null;
  for (let at = el; at; at = at.parentElement) if (at.ownerDocument.defaultView.getComputedStyle(at).position === "fixed") found = at;
  return found;
}

const KINDS = [["button,[role=button]", "button"], ["a", "link"], ["img,picture", "picture"], ["h1,h2,h3,h4,h5,h6", "heading"], ["input,textarea,select", "field"], ["li", "list item"], ["ul,ol", "list"]];
const kindOf = (el, texts) => KINDS.find(([match]) => el.matches(match))?.[1] ?? (texts.length === 1 ? "text" : !texts.length && el.querySelector("img") ? "picture" : "block");

// Any colour the browser knows, as the settings write it.
function hexOf(doc, colour) {
  const canvas = Object.assign(doc.createElement("canvas"), { width: 1, height: 1 });
  const context = canvas.getContext("2d");
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return alpha ? `#${[red, green, blue].map((n) => n.toString(16).padStart(2, "0")).join("")}` : null;
}

function behind(el) {
  const doc = el.ownerDocument;
  for (let at = el; at; at = at.parentElement) {
    const style = doc.defaultView.getComputedStyle(at);
    if (style.backgroundImage !== "none") return "a picture or gradient";
    const colour = hexOf(doc, style.backgroundColor);
    if (colour) return colour;
  }
  return null;
}

// Runs in the preview's own window.
export function measurePick(doc, parts, el, section) {
  const view = doc.defaultView;
  const { left, top, width, height } = el.getBoundingClientRect();
  const held = textsIn(doc, [el]);
  const texts = [...held.values()];
  const fixed = Boolean(fixedAround(el));
  const above = () => top + view.scrollY < topEnds(sectionsOf(doc, parts), doc.documentElement.scrollHeight);
  return {
    screen: view.innerWidth,
    phone: view.matchMedia("(max-width: 767px)").matches,
    part: section ? parts.get(section.id) : !fixed && above() ? "top" : null,
    whole: el === section,
    fixed,
    kind: kindOf(el, texts),
    named: el.getAttribute("aria-label") || el.getAttribute("alt") || "",
    left: Math.round(left),
    width: Math.round(width),
    height: Math.round(height),
    colour: held.size ? hexOf(doc, view.getComputedStyle([...held.keys()][0]).color) : null,
    behind: behind(el),
    blank: el.matches(UNREADABLE) || Boolean(el.querySelector(UNREADABLE)),
    texts,
    uneven: unevenRows(held, view),
  };
}

const short = (text) => (text.length > MOST_NAME ? `${text.slice(0, MOST_NAME - 1).trimEnd()}…` : text);
const clean = (text) => text.replace(/[\p{Cc}<>"]/gu, " ").replace(/\s+/g, " ").trim();

function sectionLabel(part) {
  if (part === "top") return "Top of page";
  return SCREENS.some((screen) => screen.part === part) ? findScreen(editorFor(part)).label : "";
}

// `label` is what the person sees on their message, and `about` is what the assistant reads.
export function describePick(report) {
  const { screen, phone, part, whole, fixed, kind, named, left, width, height, colour, texts, blank } = report;
  const section = sectionLabel(part);
  const said = clean(texts.map((text) => text.text).join(" ") || named);
  const own = short(said) || kind[0].toUpperCase() + kind.slice(1);
  const where = part ? `"${nameOf(part)}"` : fixed ? "a bar or window that stays on the screen" : "the page";
  const what = whole ? `the whole ${where} section` : `${kind === "text" ? "a text" : `a ${kind}`} in ${where}`;
  const rest = texts.length - MOST_TEXTS;
  const wrong = troubles({ sideways: false, texts, uneven: report.uneven, phone });
  return {
    label: whole ? section || own : [section, own].filter(Boolean).join(" · "),
    about: [
      `On the ${phone ? "phone" : "computer"} page, ${screen}px wide: ${what}, ${width} by ${height}px, ${left}px from the left edge.`,
      !texts.length && named ? `Its name: ${quote(named)}.` : "",
      texts.length ? `Its texts:\n${texts.slice(0, MOST_TEXTS).map(textLine).join("\n")}${rest > 0 ? `\n- and ${rest} more` : ""}` : "",
      [colour && `Text colour ${colour}.`, report.behind && `Behind it: ${report.behind}.`].filter(Boolean).join(" "),
      wrong.length ? `Looks wrong:\n${wrong.map((line) => `- ${line}`).join("\n")}` : "",
      blank ? "Maps and videos come out blank in a picture. That isn't a fault on the page." : "",
    ].filter(Boolean).join("\n"),
  };
}
