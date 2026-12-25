import { readFile } from "node:fs/promises";
import path from "node:path";

// Server-only. Emails and older pages load a ticket's code as a picture, which can't refresh, so theirs says where the code is.
export async function liveTicketImage() {
  const png = await readFile(path.join(process.cwd(), "public", "ticket-in-account.png"));
  return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300" } });
}
