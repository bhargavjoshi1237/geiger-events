import { GuestNotice, GuestShell } from "@/components/guest_pages/guest_shell";
import { publicSeason } from "@/lib/seasons/server";
import { UUID_RE } from "@/lib/sourcing/server";
import SeasonClient from "./season_client";

// Prices and open seats change with every sale, so this page is never cached.
export const dynamic = "force-dynamic";
export const metadata = { title: "Season ticket · Geiger Events", robots: { index: false } };

export default async function SeasonPage({ params }) {
  const { seasonId } = await params;
  let season = null;
  let failed = false;
  try {
    season = UUID_RE.test(seasonId) ? await publicSeason(seasonId) : null;
  } catch (error) {
    console.error("[e.season]", error);
    failed = true;
  }
  if (!season) {
    return (
      <GuestShell>
        <GuestNotice title={failed ? "Couldn't load this season ticket" : "We couldn't find this season ticket"}>
          {failed ? "Try again in a moment." : "The link may be incomplete, or the organizer has removed it."}
        </GuestNotice>
      </GuestShell>
    );
  }
  return <SeasonClient season={season} />;
}
