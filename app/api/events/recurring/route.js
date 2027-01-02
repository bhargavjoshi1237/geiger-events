import { DATE_RE } from "@/lib/meetings/time";
import { createEventDates, createSeriesDates, loadRepeatingEvent, loadSeries } from "@/lib/events/recurring_job";
import { normalizeRule, seriesRule } from "@/lib/events/recurrence";
import { UUID_RE, json, userClient } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const refused = (error) => json({ error: error.code === "42501" ? error.message : "Couldn't save the schedule. Please try again." }, error.code === "42501" ? 403 : 500);

// Saves an event's or a series' repeat rule as the signed-in person, so the database checks their role, then creates the coming dates.
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const id = String(body.eventId || body.seriesId || "");
  if (!UUID_RE.test(id)) return json({ error: "Invalid request." }, 400);
  const sb = adminClient();
  if (!sb) return json({ error: "Creating events isn't set up on this server." }, 503);
  const session = await userClient(request);
  if (!session) return json({ error: "Sign in to continue." }, 401);

  try {
    let created;
    let rule;
    if (body.eventId) {
      rule = normalizeRule(body.rule);
      const { error } = await session.sb.rpc("event_merge_meta", { p_id: id, p_patch: { recurring: rule } });
      if (error) return refused(error);
      const event = await loadRepeatingEvent(sb, id);
      if (rule.active && !event.event_date) return json({ error: "Set the event's date first." }, 409);
      created = await createEventDates(sb, event);
    } else {
      const { anchorDate, templateEventId } = body.rule || {};
      const cadence = ["Weekly", "Monthly", "Quarterly", "Custom"].includes(body.cadence) ? body.cadence : "Monthly";
      rule = { ...seriesRule(cadence, body.rule), anchorDate: DATE_RE.test(String(anchorDate || "")) ? anchorDate : null, templateEventId: UUID_RE.test(String(templateEventId || "")) ? templateEventId : null };
      if (rule.active && (!rule.anchorDate || !rule.templateEventId)) return json({ error: "Choose a first date and the event to copy." }, 400);
      const { data, error } = await session.sb.from("event_series").update({ cadence }).eq("id", id).select("id").maybeSingle();
      if (error) return refused(error);
      if (!data) return json({ error: "Series not found." }, 404);
      const merged = await session.sb.rpc("series_merge_settings", { p_id: id, p_patch: { recurrence: rule } });
      if (merged.error) return refused(merged.error);
      created = await createSeriesDates(sb, await loadSeries(sb, id));
    }
    return json({ ok: true, rule, created });
  } catch (error) {
    console.error("[events.recurring]", error);
    return json({ error: "The schedule is saved, but some dates couldn't be created. They're tried again every hour." }, 500);
  }
}
