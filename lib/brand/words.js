// Words read off a web page: codes turned into characters, and a description cut to a line.

const ENTITIES = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ldquo: "\u201c", rdquo: "\u201d", lsquo: "\u2018", rsquo: "\u2019", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026" };

export function decodeEntities(value) {
  return String(value).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

const TAGLINE_MAX = 140;

// A site's description as a line under a title. Some sites encode theirs twice, and most are longer than a line should be.
export function taglineFrom(description) {
  const text = decodeEntities(decodeEntities(description || "")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (text.length <= TAGLINE_MAX) return text;
  const sentence = /^.{20,}?[.!?]["\u201d\u2019]?(?=\s)/.exec(text)?.[0];
  if (sentence && sentence.length <= TAGLINE_MAX) return sentence;
  return `${text.slice(0, TAGLINE_MAX - 1).replace(/\s+\S*$/, "").replace(/[\s,;:\u2013\u2014-]+$/, "")}\u2026`;
}
