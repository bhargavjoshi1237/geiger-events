// A few words beside a ticket's name, such as "Best value". The organizer's own, never worked out from sales.
export const MAX_BADGE = 24;

export const badgeOf = (ticket) => (typeof ticket?.badge === "string" ? ticket.badge.replace(/\s+/g, " ").trim().slice(0, MAX_BADGE) : "");
