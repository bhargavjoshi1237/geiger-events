import { nameOf, sectionsOf, topEnds } from "./look.js";
import { fixedAround } from "./pick.js";

// Pictures of parts of the event page, taken inside the preview's own window, so the assistant can see what visitors see.

// About 1,600 tokens a picture. More adds cost, and small text is already readable at this size.
const MOST_PIXELS = 1_200_000;
const LONGEST = 1568;
const SHARPEST = 2;
const MARGIN = 12;
const WAIT_MS = 4000;
// A photo in the page can be many megabytes, and the copy only needs what fits on screen.
const PHOTO = { heavy: 150_000, longest: 1400 };
const UNREADABLE = "iframe,canvas,video";
// A part someone points at comes with some of what is around it, and an outline to say which it is.
const AROUND = { margin: 40, across: 420, height: 260 };
const OUTLINE = { gap: 5, colours: [["#ffffff", 6], ["#ff2d55", 3]] };

const within = (promise, ms) => Promise.race([promise, new Promise((done) => setTimeout(done, ms))]);

// Which part of the page one picture shows, and how big it comes out. A long section is cut off at the bottom rather than shrunk until nobody can read it.
export function cropOf({ top, bottom }, page) {
  const from = Math.max(0, Math.floor(top - MARGIN));
  const whole = Math.min(page.height, Math.ceil(bottom + MARGIN)) - from;
  const height = Math.min(whole, LONGEST);
  const scale = scaleFor(page.width, height);
  return { from, whole, height, width: Math.round(page.width * scale), tall: Math.round(height * scale) };
}

const scaleFor = (across, height) => Math.min(SHARPEST, LONGEST / Math.max(across, height), Math.sqrt(MOST_PIXELS / (across * height)));

export function cropAround(box, page) {
  const reach = (start, size, least, most) => {
    const long = Math.min(most, LONGEST, Math.max(size + AROUND.margin * 2, least));
    return [Math.max(0, Math.min(start - AROUND.margin, start + (size - long) / 2, most - long)), long].map(Math.round);
  };
  const [left, across] = reach(box.left, box.width, AROUND.across, page.width);
  const [from, height] = reach(box.top, box.height, AROUND.height, page.height);
  const scale = scaleFor(across, height);
  return { left, across, from, height, whole: height, width: Math.round(across * scale), tall: Math.round(height * scale), mark: box };
}

function placeOf(part, placed, page) {
  if (part.el) return { els: [part.el], ...part.box };
  const own = placed.filter(({ type }) => type === part);
  if (own.length) return { els: own.map(({ el }) => el), top: own[0].top, bottom: Math.max(...own.map(({ top, height }) => top + height)) };
  return part === "top" ? { els: [], top: 0, bottom: topEnds(placed, page.height) } : null;
}

const boxOf = (el) => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};

const asData = (blob) => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result);
  reader.onerror = () => fail(reader.error);
  reader.readAsDataURL(blob);
});

async function photo(url) {
  const response = await fetch(url, { cache: "force-cache", signal: AbortSignal.timeout(WAIT_MS) });
  if (!response.ok) throw new Error(`photo ${response.status}`);
  const blob = await response.blob();
  if (!blob.type.startsWith("image/") || blob.type === "image/svg+xml" || blob.size < PHOTO.heavy) return asData(blob);
  const map = await createImageBitmap(blob);
  const by = Math.min(1, PHOTO.longest / Math.max(map.width, map.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(map.width * by), height: Math.round(map.height * by) });
  canvas.getContext("2d").drawImage(map, 0, 0, canvas.width, canvas.height);
  map.close();
  return canvas.toDataURL("image/webp", 0.85);
}

// Gets the asked-for sections ready without scrolling the person's page: late photos load now, and what waits to be scrolled to shows. Gives back how to undo it.
async function prepare(doc, els) {
  const waiting = [...doc.querySelectorAll('[data-reveal="pending"]')];
  for (const el of waiting) el.dataset.reveal = "idle";
  const photos = els.flatMap((el) => [...el.querySelectorAll("img")]).filter((img) => !img.complete);
  for (const img of photos) img.loading = "eager";
  const loaded = photos.map((img) => new Promise((done) => {
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
  }));
  await within(Promise.all([doc.fonts.ready, ...loaded]), WAIT_MS);
  return () => {
    for (const el of waiting) if (el.dataset.reveal === "idle") el.dataset.reveal = "pending";
  };
}

// Sections that stick to the screen move with it, so places are read as they are at the very top. The browser never draws that moment.
function measured(doc, parts, wanted) {
  const view = doc.defaultView;
  const at = view.scrollY;
  view.scrollTo({ top: 0, behavior: "instant" });
  const placed = sectionsOf(doc, parts);
  const page = { width: view.innerWidth, height: doc.documentElement.scrollHeight };
  for (const item of wanted) if (item.el) item.box = boxOf(item.el);
  view.scrollTo({ top: at, behavior: "instant" });
  return { placed, page };
}

async function cutOut(doc, image, { left = 0, across, from, height, width, tall, mark }, background) {
  const canvas = Object.assign(doc.createElement("canvas"), { width, height: tall });
  const context = canvas.getContext("2d");
  const scale = width / across;
  context.fillStyle = background;
  context.fillRect(0, 0, width, tall);
  context.drawImage(image, left, from, across, height, 0, 0, width, tall);
  for (const [colour, thick] of mark ? OUTLINE.colours : []) {
    const { gap } = OUTLINE;
    Object.assign(context, { strokeStyle: colour, lineWidth: thick });
    // Near the edge of the picture the outline moves in, so all four sides show.
    const [x, y] = [Math.max(thick, (mark.left - left - gap) * scale), Math.max(thick, (mark.top - from - gap) * scale)];
    const [right, bottom] = [Math.min(width - thick, (mark.left - left + mark.width + gap) * scale), Math.min(tall - thick, (mark.top - from + mark.height + gap) * scale)];
    context.strokeRect(x, y, right - x, bottom - y);
  }
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.88));
}

async function loadImage(src) {
  const image = Object.assign(new Image(), { src });
  await image.decode();
  return image;
}

const colourBehind = (view, els) => els.map((el) => view.getComputedStyle(el).backgroundColor).find((colour) => !/^(transparent|rgba\(.*, 0\))$/.test(colour)) ?? "#ffffff";

// `copy` turns an element into a drawing of itself; `wanted` are section types, or `{ el }` for any other part. Gives a picture for each one that is on the page, in the order asked for.
export async function takePictures(doc, parts, wanted, copy) {
  const view = doc.defaultView;
  const first = measured(doc, parts, wanted);
  const undo = await prepare(doc, wanted.flatMap((part) => placeOf(part, first.placed, first.page)?.els ?? []));
  const fixed = [...doc.body.querySelectorAll("*")].filter((el) => view.getComputedStyle(el).position === "fixed");
  // A backdrop that fills the screen has to reach down the whole copy. Bars that stay on screen would land in the middle of a section, so they stay out.
  const backdrops = fixed.filter((el) => el.offsetHeight >= view.innerHeight && !el.closest("[role=dialog],[data-state],[data-picker]"));
  try {
    const { placed, page } = measured(doc, parts, wanted);
    const found = wanted.flatMap((part) => {
      const place = placeOf(part, placed, page);
      return place ? [{ part, ...place, crop: part.el ? cropAround(part.box, page) : { across: page.width, ...cropOf(place, page) } }] : [];
    });
    const missing = wanted.filter((part) => !found.some((item) => item.part === part));
    if (!found.length) return { width: page.width, pictures: [], missing, blank: 0 };
    // What no picture reaches is left out, and its room stays. Anything beside a section is drawn, or it would look like a gap.
    const others = placed.filter(({ top, height }) => !found.some(({ crop }) => top < crop.from + crop.height && top + height > crop.from)).map(({ el }) => el);
    const background = colourBehind(view, [doc.body, doc.documentElement]);
    let lost = 0;
    for (const el of backdrops) el.dataset.backdrop = "";
    const drawing = await copy(doc.body, {
      ...page, timeout: 1000, style: { margin: "0" }, features: { restoreScrollPosition: false },
      filter: (node) => !others.some((el) => el !== node && el.contains(node)) && (!fixed.includes(node) || backdrops.includes(node)),
      fetchFn: (url) => photo(url).catch(() => {
        lost += 1;
        return false;
      }),
      onCloneNode: (clone) => {
        for (const el of clone.querySelectorAll("[data-backdrop]")) Object.assign(el.style, { position: "absolute", inset: "0", height: `${page.height}px` });
      },
    });
    const image = await loadImage(drawing);
    const pictures = [];
    for (const { part, crop } of found) {
      const blob = await cutOut(doc, image, crop, background);
      if (blob) pictures.push({ part, blob, height: crop.height, whole: crop.whole });
    }
    const blank = lost + found.flatMap(({ els }) => els).reduce((sum, el) => sum + el.querySelectorAll(UNREADABLE).length, 0);
    return { width: page.width, pictures, missing, blank };
  } finally {
    for (const el of backdrops) delete el.dataset.backdrop;
    undo();
  }
}

// One part someone pointed at, with an outline around it. Null when it can't be drawn.
export async function takePicture(doc, parts, el, copy) {
  if (!el.isConnected || !el.getBoundingClientRect().height) return null;
  const bar = fixedAround(el);
  if (!bar) return (await takePictures(doc, parts, [{ el }], copy)).pictures[0]?.blob ?? null;
  // A bar or window that stays on the screen is drawn by itself, because on the long copy of the page it has no place.
  const [around, own] = [boxOf(bar), boxOf(el)];
  const drawing = await copy(bar, { width: around.width, height: around.height, timeout: 1000, style: { position: "static", inset: "auto", margin: "0", transform: "none" }, features: { restoreScrollPosition: false }, fetchFn: (url) => photo(url).catch(() => false) });
  const crop = cropAround({ ...own, left: own.left - around.left, top: own.top - around.top }, around);
  return cutOut(doc, await loadImage(drawing), crop, colourBehind(doc.defaultView, [bar, doc.body, doc.documentElement]));
}

// What the assistant is told with its pictures, so it doesn't take what a picture leaves out for a fault on the page.
export function describePictures({ pictures, missing, blank }, kind) {
  const shown = pictures.map(({ part, height, whole }) => `${nameOf(part)}${whole > height ? ` (the first ${height} of ${whole}px)` : ""}`);
  return {
    pictures: pictures.map(({ part, blob }) => new File([blob], `${nameOf(part)}, ${kind} page.jpg`, { type: blob.type })),
    content: [
      shown.length ? `The ${kind} page as it shows now, one picture each: ${shown.join(", ")}.` : "",
      missing.length ? `Not on the page: ${missing.map(nameOf).join(", ")}.` : "",
      shown.length ? "Bars that stay at the edge of the screen are left out." : "",
      blank ? "Maps, videos and some photos from other sites can come out blank in a picture. That isn't a fault on the page." : "",
    ].filter(Boolean).join(" "),
    ...(shown.length ? {} : { is_error: true }),
  };
}
