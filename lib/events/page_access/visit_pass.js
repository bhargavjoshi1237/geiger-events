import { lineToken } from "../line_token.js";

// The pass this tab got for a locked event. The database reads it from a header on every request, so the page's own reads work once it's open.
let pass = "";

export function setVisitPass(value) {
  pass = value || "";
}

export function withVisitPass(fetcher) {
  return (input, init) => {
    const url = String(input?.url || input);
    // Seats and stands are held straight in the database, which asks for the buyer's turn when the sale has a waiting room.
    const turn = url.includes("/rest/v1/rpc/hold_") ? lineToken() : "";
    if ((!pass && !turn) || !url.includes("/rest/v1/")) return fetcher(input, init);
    const headers = new Headers(init?.headers);
    if (pass) headers.set("x-event-pass", pass);
    if (turn) headers.set("x-line-token", turn);
    return fetcher(input, { ...init, headers });
  };
}
