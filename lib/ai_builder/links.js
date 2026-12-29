const plain = (value) => String(value ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/#.*$/, "").replace(/[/.,;:!?)\]"']+$/, "");

// Whether the person typed or attached this exact address. A web page can't talk the assistant into opening one of its own.
export function givenLink(url, texts) {
  const wanted = plain(url);
  return Boolean(wanted) && texts.some((text) => String(text).split(/[\s<>"'()[\]|]+/).some((word) => plain(word) === wanted));
}
