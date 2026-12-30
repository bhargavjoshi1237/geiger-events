// The event as its page would show it with other content on it. `live` and `next` are states as versions hold them: { columns, metadata }.

const FIELDS = {
  name: "name", type: "type", event_date: "date", event_time: "time", timezone: "timezone", venue: "venue", venue_id: "venueId", address: "address",
  city: "city", capacity: "capacity", organizer: "organizer", summary: "summary", cover_url: "coverUrl", gallery: "gallery",
};

export function eventWith(event, live, next) {
  const columns = Object.fromEntries(Object.entries(FIELDS).map(([column, field]) => [field, next.columns[column] ?? (column === "venue_id" ? null : "")]));
  // A setting this version doesn't have has to go, not stay as it is now.
  const dropped = Object.fromEntries(Object.keys(live.metadata).filter((key) => !(key in next.metadata)).map((key) => [key, undefined]));
  return { ...event, ...columns, ...dropped, ...next.metadata };
}
