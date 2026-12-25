// The pass this tab got for a locked event. The database reads it from a header on every request, so the page's own reads work once it's open.
let pass = "";

export function setVisitPass(value) {
  pass = value || "";
}

export function withVisitPass(fetcher) {
  return (input, init) => {
    if (!pass || !String(input?.url || input).includes("/rest/v1/")) return fetcher(input, init);
    const headers = new Headers(init?.headers);
    headers.set("x-event-pass", pass);
    return fetcher(input, { ...init, headers });
  };
}
