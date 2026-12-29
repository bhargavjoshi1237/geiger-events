export const eventMediaPrefix = (eventId) => `events/${eventId}`;

// Whether a stored file belongs to this event: a copied event still shows files from its past event's folder.
export const isOwnMedia = (eventId, path) => Boolean(eventId && path?.startsWith(`${eventMediaPrefix(eventId)}/`));
