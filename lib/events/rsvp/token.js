import { readSignedId, signedId } from "../page_access/signed_id.js";

// The link a guest uses to see and change their own answer.
export const rsvpToken = (registrationId, key) => signedId("rsvp", registrationId, key);
export const readRsvpToken = (value, key) => readSignedId("rsvp", value, key);
export const rsvpUrl = (baseUrl, eventId, registrationId) => `${baseUrl}/e/${eventId}/rsvp/${rsvpToken(registrationId)}`;
