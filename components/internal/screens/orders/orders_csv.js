import { addonsLine, bundleLine, orderExtras } from "@/lib/orders/extras";
import { paidWith } from "@/lib/orders/paid_with";

import { formatDateTime } from "./constants";

// The columns of an orders export. Amounts are plain numbers in the order's own currency, which has a column of its own.
// `answers` maps an order's id to its answers as text; `ticketNames` maps an event's id to its ticket names.
export function orderColumns({ ref, eventNames, ticketNames, answers }) {
  return [
    { header: "Order", value: (o) => ref(o.id) },
    { header: "Placed", value: (o) => formatDateTime(o.createdAt) },
    { header: "Status", value: (o) => o.displayStatus },
    { header: "Name", value: (o) => o.name },
    { header: "Email", value: (o) => o.email },
    { header: "Event", value: (o) => eventNames[o.eventId] || "" },
    { header: "Tickets", value: (o) => (o.lines.length > 1 ? o.ticket : `${o.quantity} × ${o.ticket}`) },
    { header: "Quantity", value: (o) => o.quantity },
    { header: "Time slot", value: (o) => slotLine(o) },
    { header: "Add-ons", value: addonsLine },
    { header: "Bundle", value: (o) => bundleLine(o, ticketNames.get(o.eventId)) },
    { header: "Answers", value: (o) => answers.get(o.id) || "" },
    { header: "Discount code", value: (o) => o.discount?.code || "" },
    { header: "Discount", value: (o) => Number(o.discount?.amount) || 0 },
    { header: "Donation", value: (o) => Number(o.donation?.amount) || 0 },
    { header: "Tax", value: (o) => Number(o.tax?.amount) || 0 },
    { header: "Total", value: (o) => o.total },
    { header: "Refunded", value: (o) => o.refundedTotal },
    { header: "Currency", value: (o) => o.currency.toUpperCase() },
    { header: "Paid with", value: (o) => paidWith(o).label || o.door?.method || "" },
  ];
}

function slotLine(order) {
  const { slot } = orderExtras(order);
  return slot ? [slot.label, slot.start ? formatDateTime(slot.start) : ""].filter(Boolean).join(", ") : "";
}
