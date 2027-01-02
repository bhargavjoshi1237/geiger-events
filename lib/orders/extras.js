// What an order holds besides its tickets, for the order screens and exports. Pure. `order` is what normalizeOrder returns.
// `ticketNames` maps the event's ticket ids to names, as a bundle's items don't always carry their own.

const list = (value) => (Array.isArray(value) ? value : []);
const money = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// Choices and add-ons are kept per ticket, so an order of three tickets holds them three times.
export function orderExtras(order, ticketNames = new Map()) {
  const tickets = Math.max(1, Number(order?.quantity) || 1);
  const choices = list(order?.offerings).flatMap((o) =>
    list(o?.choices)
      .filter((c) => c?.label)
      .map((c) => ({ name: [o.offering, c.label].filter(Boolean).join(": "), quantity: tickets, amount: money(c.price * tickets) })),
  );
  const addons = list(order?.purchasables)
    .filter((p) => p?.name)
    .map((p) => ({ name: p.name, quantity: Math.max(1, Number(p.quantity) || 1) * tickets, amount: money(p.total * tickets) }));
  const slot = order?.slot ? { label: order.slot.label || "", start: order.slot.start || "" } : null;
  const bundle = order?.bundle ? { name: order.bundle.name || "Bundle", items: list(order.bundle.items).map((i) => ({ name: i.name || ticketNames.get(String(i.ticketId)) || "Ticket", qty: Number(i.qty) || 1 })) } : null;
  return { slot: slot && (slot.label || slot.start) ? slot : null, bundle, addons: [...choices, ...addons] };
}

// The same as text, for one cell of an export: "Meal: Fish × 2; T-shirt × 4".
export const addonsLine = (order) => orderExtras(order).addons.map((a) => `${a.name} × ${a.quantity}`).join("; ");

export function bundleLine(order, ticketNames) {
  const { bundle } = orderExtras(order, ticketNames);
  if (!bundle) return "";
  const items = bundle.items.map((i) => `${i.qty} × ${i.name}`).join(", ");
  return items ? `${bundle.name} (${items})` : bundle.name;
}

// Packages are sold as tickets, and this is how their ids start.
export const packageIds = (order) => list(order?.lines).map((l) => String(l.ticketId || "")).filter((id) => id.startsWith("pkg-"));
