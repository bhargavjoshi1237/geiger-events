const BARE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#:]|$)/i;
const TAIL = /[.,;:!?…–—*_~'"’”)\]}]$/;

// Same address, whichever way it was written: the scheme, www, the case of the host, a last slash and #parts don't matter.
function plain(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch {
    return "";
  }
}

// Every way to read a piece of text as an address: brackets and full stops at its end may or may not belong to it.
function readings(word) {
  const found = [];
  for (let rest = word; rest; rest = rest.slice(0, -1)) {
    found.push(plain(rest));
    if (!TAIL.test(rest)) break;
  }
  return found;
}

function linksIn(text) {
  return String(text).split(/[\s<>"`|]+|(?=https?:\/\/)/i)
    .map((word) => word.replace(/^[('"[{*_~“‘]+/, ""))
    .filter((word) => /^https?:\/\//i.test(word) || BARE.test(word))
    .flatMap(readings);
}

// Whether the person typed or attached this exact address. A web page can't talk the assistant into opening one of its own.
export function givenLink(url, texts) {
  const wanted = plain(String(url ?? "").trim());
  return Boolean(wanted) && texts.some((text) => linksIn(text).includes(wanted));
}
