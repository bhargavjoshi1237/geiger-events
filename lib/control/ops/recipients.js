import { must } from "../scope.js";

export async function segmentName(db, segmentId) {
  if (!segmentId) return "All contacts";
  const row = must(await db.from("contact_segments").select("name").eq("id", segmentId).maybeSingle(), "campaigns.segment");
  return row?.name || "Segment";
}
