// What the assistant learns from looking at the page: sizes, line counts and what looks wrong, in words. `measurePage` runs inside the preview; `describePage` turns its numbers into text.

// How tall a usual screen is, because the preview's own window can be any height.
const SCREEN = { phone: 844, computer: 900 };
const MOST_TEXTS = 26;
const MOST_LINES = { phone: 6, computer: 8 };
const UNEVEN = 4;
const MOST_IN_CELL = 3;
const STRAY = /&(?:[a-z]{2,8}|#\d{2,5});|<\/?[a-z][^>]*>/i;
const SMALL_PX = 11;

const round = (n) => Math.round(n * 10) / 10;
const quote = (text, max = 60) => `"${text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text}"`;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const inLine = new Set(["inline", "contents"]);

// The element a piece of text is laid out in: the nearest one that isn't part of a line itself. A title counts as one text, however it is split.
function holderOf(node, view) {
  const title = node.parentElement.closest("h1");
  if (title) return title;
  let el = node.parentElement;
  while (el.parentElement && inLine.has(view.getComputedStyle(el).display)) el = el.parentElement;
  return el;
}

// A row that scrolls, or one that moves by itself, runs past the edge on purpose.
const runsOn = (el, view) => {
  for (let at = el; at && at !== el.ownerDocument.body; at = at.parentElement) if (view.getComputedStyle(at).overflowX !== "visible" && at.scrollWidth > at.clientWidth + 1) return true;
  return false;
};

// Boxes that share a line overlap for more than half their height.
export function countLines(boxes) {
  let [lines, bottom] = [0, -Infinity];
  for (const box of boxes.toSorted((a, b) => a.top - b.top)) {
    if (box.top > bottom - box.height / 2) lines += 1;
    else if (box.bottom <= bottom) continue;
    bottom = Math.max(bottom, box.bottom);
  }
  return lines;
}

function measureText(el, nodes, view) {
  const style = view.getComputedStyle(el);
  const box = el.getBoundingClientRect();
  // Text for screen readers only is a pixel big.
  if (box.width < 2 || box.height < 2 || style.visibility === "hidden" || el.closest("[aria-hidden=true]")) return null;
  const boxes = nodes.flatMap((node) => {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((line) => line.width > 0 && line.height > 0);
  });
  if (!boxes.length) return null;
  return {
    text: nodes.map((node) => node.data).join(" ").replace(/\s+/g, " ").trim(),
    title: el.tagName === "H1",
    size: round(Math.max(...nodes.map((node) => parseFloat(view.getComputedStyle(node.parentElement).fontSize)))),
    lines: countLines(boxes),
    cut: style.overflowY !== "visible" && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2),
    off: boxes.some((line) => line.right > view.innerWidth + 1 || line.left < -1) && !runsOn(el, view),
  };
}

// Small neighbours in one row where one runs on far longer than the other. Whole columns of a page are meant to differ.
function unevenRows(texts, view) {
  const rows = [];
  const parents = new Set();
  for (const el of texts.keys()) for (let at = el.parentElement, i = 0; at && i < 3; at = at.parentElement, i += 1) parents.add(at);
  for (const el of parents) {
    if (!/grid|flex/.test(view.getComputedStyle(el).display) || el.children.length < 2 || el.children.length > 4) continue;
    const cells = [...el.children].map((child) => {
      const inside = [...texts].filter(([holder]) => child.contains(holder)).map(([, text]) => text);
      return { top: child.getBoundingClientRect().top, count: inside.length, lines: inside.reduce((sum, text) => sum + text.lines, 0), text: inside.map((text) => text.text).join(" / ") };
    }).filter((cell) => cell.count);
    if (cells.length < 2 || cells.some((cell) => cell.count > MOST_IN_CELL || Math.abs(cell.top - cells[0].top) > 4)) continue;
    const [short, long] = [cells.reduce((a, b) => (b.lines < a.lines ? b : a)), cells.reduce((a, b) => (b.lines > a.lines ? b : a))];
    if (long.lines - short.lines >= UNEVEN) rows.push({ short: { text: short.text, lines: short.lines }, long: { text: long.text, lines: long.lines } });
  }
  return rows;
}

// Runs in the preview's own window. `parts` says which section each id on the page is.
export function measurePage(doc, parts, part = "top") {
  const view = doc.defaultView;
  const placed = [...parts].flatMap(([id, type]) => {
    const el = doc.getElementById(id);
    return el?.offsetHeight ? [{ el, type, top: el.getBoundingClientRect().top + view.scrollY, height: el.offsetHeight }] : [];
  }).toSorted((a, b) => a.top - b.top);
  const others = placed.filter((section) => section.type !== "top");
  const own = placed.filter((section) => section.type === part);
  // On most computer layouts the top is only a mark, so there it is everything above the first section.
  const above = part === "top" && !own.length;
  const end = above ? Math.min(doc.documentElement.scrollHeight, ...others.filter((section) => section.type !== "register").map((section) => section.top)) : 0;
  const roots = above ? [doc.body] : own.map((section) => section.el);

  const held = new Map();
  for (const root of roots) {
    const walker = doc.createTreeWalker(root, view.NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.data.trim() || node.parentElement.closest("style,script,noscript,svg,[data-edit-section]")) continue;
      if (above && others.some((section) => section.el.contains(node))) continue;
      const holder = holderOf(node, view);
      if (above && holder.getBoundingClientRect().top + view.scrollY >= end) continue;
      held.set(holder, [...(held.get(holder) || []), node]);
    }
  }
  const texts = new Map([...held].map(([el, nodes]) => [el, measureText(el, nodes, view)]).filter(([, text]) => text));
  return {
    width: view.innerWidth,
    phone: view.matchMedia("(max-width: 767px)").matches,
    height: doc.documentElement.scrollHeight,
    sideways: doc.documentElement.scrollWidth > view.innerWidth + 1,
    bar: doc.querySelector("[data-phone-dock]")?.offsetHeight || 0,
    sections: placed.map(({ type, height }) => ({ type, height })),
    part: roots.length ? part : null,
    texts: [...texts.values()],
    uneven: unevenRows(texts, view),
  };
}

function troubles({ sideways, texts, uneven, phone }) {
  const most = MOST_LINES[phone ? "phone" : "computer"];
  return [
    sideways && "The page is wider than the screen, so it scrolls sideways.",
    ...uneven.map(({ short, long }) => `Uneven side by side: ${quote(short.text)} takes ${count(short.lines, "line")} next to ${quote(long.text)} with ${long.lines}.`),
    ...texts.filter((text) => text.title && text.lines > 3).map((text) => `The title takes ${text.lines} lines.`),
    ...texts.filter((text) => !text.title && text.size >= 18 && text.lines > most).map((text) => `Long text in large letters: ${quote(text.text)} takes ${text.lines} lines.`),
    ...texts.filter((text) => text.off).map((text) => `Runs off the screen: ${quote(text.text)}.`),
    ...texts.filter((text) => text.cut).map((text) => `Cut off: ${quote(text.text)}.`),
    ...texts.filter((text) => STRAY.test(text.text)).map((text) => `Shows stray code: ${quote(text.text.slice(Math.max(0, text.text.search(STRAY) - 20)))}.`),
    ...texts.filter((text) => text.size < SMALL_PX).map((text) => `Too small to read easily: ${quote(text.text)} at ${text.size}px.`),
  ].filter(Boolean);
}

// The ticket card is "register" inside the page and "tickets" everywhere else.
const nameOf = (type) => (type === "register" ? "tickets" : type);
export const partOf = (name) => (name === "tickets" ? "register" : name);

export function describePage(report) {
  const kind = report.phone ? "phone" : "computer";
  const screens = (px) => round(px / SCREEN[kind]);
  const found = troubles(report);
  const rest = report.texts.length - MOST_TEXTS;
  return [
    `The ${kind} page as it shows now, ${report.width}px wide and ${screens(report.height)} screens long.${report.bar ? ` A buy bar covers the bottom ${report.bar}px.` : ""}`,
    `Sections from top to bottom, in screens: ${report.sections.map(({ type, height }) => `${nameOf(type)} ${screens(height)}`).join(", ")}.`,
    ...(report.part ? [
      `Every text in "${nameOf(report.part)}":`,
      ...report.texts.slice(0, MOST_TEXTS).map((text) => `- ${text.title ? "Title " : ""}${quote(text.text)}: ${text.size}px, ${count(text.lines, "line")}`),
      ...(rest > 0 ? [`- and ${rest} more`] : []),
      found.length ? `Looks wrong:\n${found.map((line) => `- ${line}`).join("\n")}` : "Nothing is cut off, uneven or off the screen here.",
    ] : ["That section isn't on the page."]),
  ].join("\n");
}
