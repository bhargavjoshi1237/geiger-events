import { ownReturnUrl } from "@/lib/net/return_url";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { buySeason, holdSeasonSeats, quoteSeason, releaseSeasonSeats, seasonOrderStatus, takenSeats } from "@/lib/seasons/server";
import { json, UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const MOST_SEATS = 20;

// How many times one address may do each thing in 10 minutes. Holding is counted per click on the map.
const LIMITS = { taken: 60, hold: 300, release: 300, quote: 60, buy: 20, status: 400 };

// Everything a buyer does on a season ticket's page. Body { action, token } plus:
// hold { seatIds }, buy { name, email, shownTotal, returnUrl }, status { order }.
export async function POST(request, { params }) {
  const { seasonId } = await params;
  if (!UUID_RE.test(String(seasonId || ""))) return json({ error: "This season ticket doesn't exist." }, 404);
  const body = (await request.json().catch(() => null)) || {};
  const { action, token } = body;
  if (!Object.hasOwn(LIMITS, action)) return json({ error: "Unknown action." }, 400);
  if (action !== "status" && (typeof token !== "string" || token.length < 8 || token.length > 100)) return json({ error: "Reload the page and try again." }, 400);
  try {
    if (!(await underLimit(adminClient(), `season-${action}:${seasonId}:${callerKey(request)}`, LIMITS[action], 600))) return json({ error: "Too many tries from your network. Try again in a few minutes." }, 429);
    let res;
    if (action === "taken") res = await takenSeats(seasonId, token);
    else if (action === "release") res = await releaseSeasonSeats(seasonId, token);
    else if (action === "quote") res = await quoteSeason(seasonId, token);
    else if (action === "hold") {
      const seatIds = Array.isArray(body.seatIds) ? [...new Set(body.seatIds)] : [];
      if (!seatIds.length || seatIds.length > MOST_SEATS || !seatIds.every((id) => UUID_RE.test(String(id)))) return json({ error: "Pick your seats first." }, 400);
      res = await holdSeasonSeats(seasonId, { token, seatIds });
    } else if (action === "buy") {
      const returnUrl = ownReturnUrl(request, body.returnUrl)?.split(/[?#]/)[0];
      if (!returnUrl) return json({ error: "Missing return URL." }, 400);
      res = await buySeason(seasonId, { token, name: body.name, email: body.email, shownTotal: body.shownTotal, returnUrl });
    } else {
      res = (UUID_RE.test(String(body.order || "")) && (await seasonOrderStatus(seasonId, body.order))) || { status: "missing" };
    }
    return res.error ? json({ error: res.error }, res.status || 400) : json(res);
  } catch (e) {
    console.error(`[season.${action}]`, e);
    return json({ error: "Something went wrong. Please try again." }, 503);
  }
}
