import { badgeOf } from "@/lib/events/ticket_badge";

// The organizer's few words beside a ticket's name.
export function TicketBadge({ ticket }) {
  const words = badgeOf(ticket);
  if (!words) return null;
  return <span data-text="tickets-details" className="shrink-0 whitespace-nowrap rounded-full bg-foreground/10 px-2 py-0.5 text-[11px] font-medium text-foreground">{words}</span>;
}
