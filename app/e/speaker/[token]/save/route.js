import { recordById } from "@/lib/conference/db";
import { savePhoto } from "@/lib/conference/files";
import { speakerInput } from "@/lib/conference/input";
import { withLink } from "@/lib/conference/links";
import { saveSpeaker, speakerPage, tellTeam } from "@/lib/conference/speaker_server";
import { guestBaseUrl } from "@/lib/guest_emails/runner";

// POST from a speaker's own page: { reply: "yes" | "no" }, { fields: {…} } or a photo as form data.
export async function POST(request, { params }) {
  return withLink("speaker", request, params, async ({ sb, link, body }) => {
    const speaker = await recordById(sb, link.subject_id, "speaker");
    if (!speaker) return { error: "The organizer has removed this page.", status: 404 };
    if (typeof body.get === "function") {
      const photo = await savePhoto(sb, speaker, body.get("photo"));
      if (photo.error) return photo;
      await saveSpeaker(sb, speaker.id, {}, { cover_url: photo.url });
    } else if (body.reply === "yes" || body.reply === "no") {
      const status = body.reply === "yes" ? "Confirmed" : "Declined";
      if (speaker.status !== status) {
        await saveSpeaker(sb, speaker.id, { repliedAt: new Date().toISOString() }, { status });
        await tellTeam(sb, link, `${speaker.name} ${status === "Confirmed" ? "will speak" : "can't speak"}`, `${speaker.name} answered your invitation: ${status === "Confirmed" ? "yes" : "no"}.`, { url: `${guestBaseUrl(request)}/project/${speaker.project_id}` });
      }
    } else {
      const fields = speakerInput(body.fields);
      if (typeof body.fields?.avNone === "boolean") fields.avNone = body.fields.avNone;
      if (typeof body.fields?.anyTime === "boolean") fields.anyTime = body.fields.anyTime;
      if (!Object.keys(fields).length) return { error: "There's nothing to save." };
      await saveSpeaker(sb, speaker.id, fields);
    }
    return { view: (await speakerPage(sb, link)).view };
  });
}
