import { isSupportedMediaUrl } from "../events/gallery.js";
import { planBlocks, webAddress } from "./blocks.js";
import { LEFT_STANDARD, currentDesign, designEdits, openedUp } from "./design.js";
import { planList } from "./lists.js";
import { refuse } from "./refuse.js";
import { clip } from "./values.js";

// Puts a picture the person gave on the page. The page itself stores an attached one first, and hands its address over as `link`.

export const PLACES = ["cover", "gallery", "logo", "background", "guest", "schedule", "page"];
const MOST_PHOTOS = 200;
const IN_LIST = { guest: ["event.guests", "guest"], schedule: ["event.schedule", "session"] };

const text = (description, more) => ({ type: "string", description, ...more });
export const PICTURE_SCHEMA = {
  file: text("Name of the picture they attached in this chat, exactly as it was sent."),
  link: text("Address of a picture they wrote to you, instead of file."),
  place: { type: "string", enum: PLACES, description: "cover is the main picture, gallery adds a photo, background goes behind the whole page, guest and schedule need item, page puts it between the sections." },
  item: text("The guest's or session's id."),
  after: text("For page: the section or block it comes after."),
  caption: text("For page: a small line under it."),
};

const called = ({ file }) => (file ? clip(file, 60) : "from their link");

// The page's own look with one more picture in it.
function onDesign(row, change, about) {
  const { design, theme, built } = currentDesign(row);
  const next = { ...openedUp(design), theme: { ...theme, ...change(theme) } };
  const notes = [
    design.mode === "standard" && LEFT_STANDARD,
    built && "This page was built in the page builder, so check there that it shows.",
  ].filter(Boolean);
  return { target: "design", title: "Page design", section: "design", notes, ...about, edits: designEdits(row, next) };
}

export function planPicture(row, input) {
  const { place, item, after, caption } = input;
  if (!input.link) throw refuse("Say which picture: file for one they attached in this chat, or link for an address they wrote.");
  const link = webAddress("link", input.link);
  if (!isSupportedMediaUrl(link)) throw refuse("That address can't be used for a picture.");
  const name = called(input);

  if (IN_LIST[place]) {
    const [id, word] = IN_LIST[place];
    if (!item) throw refuse(`Say whose picture it is: item is the ${word}'s id in ${id}.`);
    const plan = planList(row, { id, change: [{ id: item, image: link }] });
    return { ...plan, lines: plan.lines.map((line) => ({ ...line, text: `${line.text.split(":")[0]}: new picture, ${name}` })) };
  }
  if (place === "page") {
    const plan = planBlocks(row, { add: [{ kind: "picture", link, ...(after ? { after } : {}), ...(caption ? { caption } : {}) }] });
    return { ...plan, lines: plan.lines.map((line) => ({ ...line, text: caption ? line.text : line.text.replace("Picture", `Picture ${name}`) })) };
  }
  if (place === "logo") return onDesign(row, (theme) => ({ logo: { ...theme.logo, url: link } }), { lines: [{ text: `Logo: ${name}` }] });
  if (place === "background") return onDesign(row, (theme) => ({ background: { ...theme.background, type: "image", value: link } }), { lines: [{ text: `Picture behind the page: ${name}` }] });

  const about = { target: place, section: "cover", notes: [] };
  if (place === "cover") return { ...about, title: "Cover picture", lines: [{ text: `Cover picture: ${name}` }], edits: [{ path: ["columns", "cover_url"], value: link }] };
  const gallery = Array.isArray(row.gallery) ? row.gallery : [];
  if (gallery.length >= MOST_PHOTOS) throw refuse(`The gallery already holds ${MOST_PHOTOS} photos.`);
  const hidden = currentDesign(row).design.showGallery === false;
  return { ...about, title: "Gallery", lines: [{ text: `Added to the gallery: ${name}` }], notes: hidden ? ["The gallery is switched off on the page. The person can turn it on in Page design."] : [], edits: [{ path: ["columns", "gallery"], value: [...gallery, link] }] };
}
