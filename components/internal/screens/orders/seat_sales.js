import { eventMoney } from "../../../../lib/events/money.js";
import { isStanding, publicPlacesLeft, ticketPlaces } from "../../../../lib/seating/zones.js";
import { nextColor } from "../events/seating/colors.js";
import { STATUS_WORDS, seatFacts } from "../events/seating/seat_state.js";
import { seatName } from "../events/seating/selection.js";

// What sold on an event's seat map, where and for how much. The map, its labels and its key all read from here, so they can't disagree.

// "off" is a seat nobody can buy: a house seat, or one with no ticket.
export const STATUS_LABELS = {
  sold: "Sold",
  given: "Given away",
  held: "Held",
  checkout: "In a checkout",
  open: "Open",
  off: "Not on sale",
};

const NO_TICKET = "none";

const num = (n) => n.toLocaleString("en-US");
const cents = (n) => Math.round(n * 100) / 100;
const bump = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "");
const newTally = () => ({ seats: 0, sold: 0, given: 0, held: 0, checkout: 0, open: 0, off: 0, money: new Map() });

const eventCurrency = (event) => String(event?.payments?.currency || "usd").toLowerCase();
// The currency the order was paid in, because an event can change its own after its first sales.
export const orderCurrency = (order, event) => String(order?.stripePaymentDetails?.checkoutSession?.currency || eventCurrency(event)).toLowerCase();

// Money is kept per currency and never added across them: Map { "usd" => 120 }.
function addMoney(money, currency, amount) {
  if (amount) money.set(currency, cents((money.get(currency) || 0) + amount));
}

// One text per currency: ["$120", "€80"], or the event's own zero.
export function moneyTexts(money, event) {
  const amounts = money.size ? [...money] : [[eventCurrency(event), 0]];
  return amounts.map(([currency, amount]) => eventMoney({ payments: { currency } })(amount));
}

// The places each order took without a chair: Map { orderId => [{ ticketId, qty, amount }] }. `amount` is null for a bundle, which has one price for everything in it.
function standingByOrder(orders, seatedIds, tickets) {
  const seatedGroups = new Set(orders.filter((o) => seatedIds.has(o.id)).map((o) => o.group?.id).filter(Boolean));
  const idByName = new Map([...tickets].reverse().map((t) => [t.name, String(t.id)]));
  const places = new Map();
  for (const order of orders) {
    // A full refund gives chairs back, so standing places are treated the same.
    if (order.cancelledAt || order.displayStatus === "Refunded") continue;
    // Only chairs can be bought as a mix of tickets, and a group's chairs all hang on its first order.
    if (seatedIds.has(order.id) || order.lines.length > 1 || seatedGroups.has(order.group?.id)) continue;
    const items = order.bundle?.items;
    if (items?.length) {
      places.set(order.id, items.map((item) => ({ ticketId: String(item.ticketId), qty: Math.max(1, Number(item.qty) || 1) * order.quantity, amount: null })));
      continue;
    }
    // Early bird goes back on, so this reads like the seats' prices. The order's own price and quantity follow an edit; its line doesn't.
    const price = order.price + (Number(order.earlybird?.perTicket) || 0);
    places.set(order.id, [{ ticketId: order.lines[0]?.ticketId ?? idByName.get(order.ticket), qty: order.quantity, amount: price * order.quantity }]);
  }
  return places;
}

// Standing zones by the ticket they sell. Orders don't say which zone, so zones under one ticket are one pool.
function standingPools({ event, live, places, orderById, ticketNames }) {
  const tiers = event?.seating?.sectionTiers || {};
  const pools = new Map();
  for (const section of live.sections) {
    const tier = tiers[section.id];
    if (!isStanding(section) || tier == null || tier === "") continue;
    const ticketId = String(tier);
    if (pools.has(ticketId)) continue;
    const own = ticketPlaces(live.sections, tiers, ticketId);
    const onSale = ticketNames.has(ticketId);
    const left = onSale ? publicPlacesLeft({ places: own, ticketId, ticketSold: event.ticketSold, seats: live.seats, taken: live.taken }) : 0;
    pools.set(ticketId, {
      key: `standing:${ticketId}`,
      ticketId,
      ticketName: ticketNames.get(ticketId) || "",
      zones: own.standing.map((s) => ({ id: s.id, name: s.name || "Standing" })),
      capacity: own.capacity,
      sold: 0,
      bundled: 0,
      // Without a capacity there is nothing to run out of.
      left: own.capacity ? left : null,
      money: new Map(),
    });
  }
  for (const [orderId, parts] of places) {
    for (const { ticketId, qty, amount } of parts) {
      const pool = pools.get(ticketId);
      if (!pool) continue;
      pool.sold += qty;
      if (amount == null) pool.bundled += qty;
      else addMoney(pool.money, orderCurrency(orderById.get(orderId), event), amount);
    }
  }
  // Places that are neither: the database keeps a cancelled or refunded order's place off sale.
  for (const pool of pools.values()) pool.off = pool.left == null ? 0 : Math.max(0, pool.capacity - pool.sold - pool.left);
  return pools;
}

// `live` and `assignments` are the event's seats as read; `orders` may hold other events' orders too.
export function seatSales({ event, index, live, assignments, orders }) {
  const tickets = (Array.isArray(event?.tickets) ? event.tickets : []).filter((t) => t?.id != null);
  const ticketNames = new Map(tickets.map((t) => [String(t.id), t.name || "Untitled ticket"]));
  const own = orders.filter((o) => o.eventId === event.id);
  const orderById = new Map(own.map((o) => [o.id, o]));

  // A cancelled order holds nothing, even when the seats were read just before it was cancelled.
  const isGone = (a) => Boolean(a.orderId && (orderById.has(a.orderId) ? orderById.get(a.orderId).cancelledAt : a.order?.status === "cancelled"));
  const taken = new Set(live.taken);
  const current = [];
  for (const a of assignments) {
    if (isGone(a)) taken.delete(a.seatId);
    else current.push(a);
  }
  const facts = seatFacts({ index, assignments: current, taken, paint: live.paint, seating: event.seating, tickets });

  const groups = new Map();
  const sections = new Map();
  const totals = newTally();
  const statusById = new Map();
  const groupById = new Map();
  const seatOrders = [];
  for (const seat of index.seatById.values()) {
    const level = facts.levelOf(seat);
    const [ticketId] = facts.ticketIdsOf(seat);
    const key = level ? `level:${level.id}` : ticketId ? `ticket:${ticketId}` : NO_TICKET;
    if (!groups.has(key)) groups.set(key, { ...newTally(), key, tickets: new Map() });
    if (!sections.has(seat.sectionId)) sections.set(seat.sectionId, { ...newTally(), groups: new Map() });
    const group = groups.get(key);
    const section = sections.get(seat.sectionId);

    let status = facts.statusOf(seat);
    if (status === "house" || (status === "open" && !ticketId)) status = "off";
    statusById.set(seat.id, status);
    groupById.set(seat.id, group);
    bump(section.groups, key);

    const assignment = facts.assignmentOf(seat);
    if (assignment?.orderId) seatOrders.push({ seatId: seat.id, sectionId: seat.sectionId, orderId: assignment.orderId });
    for (const tally of [group, section, totals]) {
      tally.seats += 1;
      tally[status] += 1;
      if (status === "sold") addMoney(tally.money, orderCurrency(orderById.get(assignment.orderId), event), assignment.price);
    }
    if (status === "sold") bump(group.tickets, ticketNames.get(String(assignment.ticketId)) || "Another ticket");
  }

  const places = standingByOrder(own, new Set(assignments.map((a) => a.orderId).filter(Boolean)), tickets);
  const pools = standingPools({ event, live, places, orderById, ticketNames });

  // Levels keep their own colour; tickets take the ones that are left, in the event's order.
  const rows = facts.levels.map((level) => ({ key: `level:${level.id}`, name: level.name, color: level.color }));
  for (const ticket of tickets) {
    const id = String(ticket.id);
    if (!groups.has(`ticket:${id}`) && !pools.has(id)) continue;
    rows.push({ key: `ticket:${id}`, name: ticketNames.get(id), color: nextColor(rows) });
    if (pools.has(id)) pools.get(id).color = rows.at(-1).color;
  }
  rows.push({ key: NO_TICKET, name: STATUS_LABELS.off, color: null });
  for (const row of rows) if (groups.has(row.key)) Object.assign(groups.get(row.key), row);

  // Sold seats that aren't on the map any more, such as after the event changed maps.
  const elsewhere = { sold: 0, given: 0, money: new Map() };
  for (const a of current) {
    if (index.seatById.has(a.seatId) || a.status === "blocked") continue;
    if (a.status === "comp") elsewhere.given += 1;
    else {
      elsewhere.sold += 1;
      addMoney(elsewhere.money, orderCurrency(orderById.get(a.orderId), event), a.price);
    }
  }

  const standing = [...pools.values()];
  const zonePool = new Map(standing.flatMap((pool) => pool.zones.map((zone) => [zone.id, pool])));
  const standingTotals = { sold: 0, left: 0, off: 0, capacity: 0, money: new Map() };
  for (const pool of standing) {
    for (const key of ["sold", "left", "off", "capacity"]) standingTotals[key] += pool[key] || 0;
    for (const [currency, amount] of pool.money) addMoney(standingTotals.money, currency, amount);
  }
  // Everything in the key: seats and standing places.
  const money = new Map(totals.money);
  for (const [currency, amount] of standingTotals.money) addMoney(money, currency, amount);

  return {
    levels: facts.levels,
    groups: rows.filter((row) => groups.has(row.key)).map((row) => groups.get(row.key)),
    standing,
    totals,
    standingTotals,
    money,
    elsewhere,
    sections,
    orderById,
    ticketNames,
    seatOrders,
    places,
    poolOf: (section) => zonePool.get(section.id) || null,
    statusOf: (seat) => statusById.get(seat.id) || "off",
    groupOf: (seat) => groupById.get(seat.id) || null,
    assignmentOf: facts.assignmentOf,
    holdOf: facts.holdOf,
    levelOf: facts.levelOf,
    ticketIdsOf: facts.ticketIdsOf,
  };
}

// The seats and standing places behind the orders a search or filter left in.
export function matchSales(sales, matching) {
  const ids = new Set(matching.map((o) => o.id));
  // Finding anybody in a group finds the group's seats, which are all on its first order.
  const groups = new Set(matching.map((o) => o.group?.id).filter(Boolean));
  const seats = new Set();
  const bySection = new Map();
  for (const { seatId, sectionId, orderId } of sales.seatOrders) {
    if (!ids.has(orderId) && !groups.has(sales.orderById.get(orderId)?.group?.id)) continue;
    seats.add(seatId);
    bump(bySection, sectionId);
  }
  let standing = 0;
  const byTicket = new Map();
  const zoned = new Set(sales.standing.map((pool) => pool.ticketId));
  for (const id of ids) {
    for (const { ticketId, qty } of sales.places.get(id) || []) {
      if (!zoned.has(ticketId)) continue;
      standing += qty;
      bump(byTicket, ticketId, qty);
    }
  }
  const inSection = (section) => (isStanding(section) ? byTicket.get(sales.poolOf(section)?.ticketId) : bySection.get(section.id)) || 0;
  return { seats, standing, inSection };
}

const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

// "12 seats and 4 standing places match."
export function matchText({ seats, standing }) {
  const parts = [];
  if (seats.size || !standing) parts.push(plural(seats.size, "seat", "seats"));
  if (standing) parts.push(plural(standing, "standing place", "standing places"));
  return `${parts.join(" and ")} ${seats.size + standing === 1 ? "matches" : "match"}`;
}

// What a colour in the key covers besides sold and open seats: "3 given away, 2 held".
export const extrasText = (tally) =>
  ["given", "held", "checkout", "off"]
    .filter((status) => tally[status])
    .map((status) => `${num(tally[status])} ${STATUS_LABELS[status].toLowerCase()}`)
    .join(", ");

// Which tickets a level's seats sold under, when it was more than one: "Adult 12, Child 4".
export const splitText = (group) =>
  group.tickets.size > 1
    ? [...group.tickets]
        .sort((a, b) => b[1] - a[1])
        .map(([name, n]) => `${name} ${num(n)}`)
        .join(", ")
    : "";

export const zoneNames = (pool) => listed(pool.zones.map((zone) => zone.name));

export const soldOf = (sold, capacity) => (capacity ? `${num(sold)} of ${num(capacity)}` : num(sold));

// Who has a sold or given seat, and what they paid for it.
function takenFacts({ sales, event }, seat) {
  const a = sales.assignmentOf(seat);
  const order = sales.orderById.get(a.orderId) || null;
  const line = order?.lines.find((l) => l.ticketId != null && l.ticketId === String(a.ticketId));
  return {
    order,
    name: order?.name || a.attendeeName || a.order?.name || "",
    email: order?.email || a.order?.email || "",
    ticket: sales.ticketNames.get(String(a.ticketId)) || line?.name || a.order?.ticket || "",
    price: sales.statusOf(seat) === "sold" ? a.price || 0 : 0,
    currency: orderCurrency(order, event),
  };
}

function takenLabel(ctx, seat, status) {
  const { order, name, email, ticket, price, currency } = takenFacts(ctx, seat);
  const who = name || email || "No name";
  const refund = order && order.displayStatus !== "Paid" ? order.displayStatus.toLowerCase() : "";
  return [status === "given" ? `given to ${who}` : who, ticket, price ? eventMoney({ payments: { currency } })(price) : "free", refund];
}

const LIST_HEAD = ["Section", "Row", "Seat", "Type", "Status", "Price level", "Ticket", "Price", "Currency", "Name", "Email", "Order", "Order status", "Held for", "Note"];
const natural = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true });

// Every seat with who has it, for a spreadsheet: a heading and then one row per seat. `found` keeps only the seats a search left in.
export function seatList(ctx, { found = null, refOf = (order) => order.id, kindOf = (kind) => kind } = {}) {
  const { sales, index } = ctx;
  const sectionName = (seat) => index.sectionById.get(seat.sectionId)?.name || "Section";
  const seats = [...index.seatById.values()]
    .filter((seat) => !found || found.seats.has(seat.id))
    .sort((a, b) => natural(sectionName(a), sectionName(b)) || natural(a.sectionId, b.sectionId) || natural(a.rowLabel, b.rowLabel) || natural(a.seatLabel, b.seatLabel));
  return [
    LIST_HEAD,
    ...seats.map((seat) => {
      const status = sales.statusOf(seat);
      const taken = status === "sold" || status === "given" ? takenFacts(ctx, seat) : null;
      const order = taken?.order;
      return [
        sectionName(seat),
        seat.rowLabel ?? "",
        seat.seatLabel ?? "",
        kindOf(seat.kind),
        STATUS_LABELS[status],
        sales.levelOf(seat)?.name || "",
        taken ? taken.ticket : sales.ticketIdsOf(seat).map((id) => sales.ticketNames.get(id)).filter(Boolean).join(", "),
        taken ? taken.price : "",
        taken ? taken.currency.toUpperCase() : "",
        taken?.name || "",
        taken?.email || "",
        order ? refOf(order) : "",
        order?.displayStatus || "",
        status === "held" ? sales.holdOf(seat)?.name || "" : "",
        seat.note || "",
      ];
    }),
  ];
}

// "Orchestra F12 · Ada Lovelace · Adult · $50", or what an unsold seat is.
export function seatText({ sales, index, event }, seat) {
  const status = sales.statusOf(seat);
  const parts = [seatName(index, seat)];
  if (status === "sold" || status === "given") parts.push(...takenLabel({ sales, event }, seat, status));
  else if (status === "held") {
    const hold = sales.holdOf(seat);
    parts.push(hold ? `held under ${hold.name}` : STATUS_WORDS.held);
  } else if (status === "checkout") parts.push(STATUS_WORDS.checkout);
  else if (status === "off") parts.push(seat.kind === "house" ? STATUS_WORDS.house : "not on sale");
  else {
    const names = sales.ticketIdsOf(seat).map((id) => sales.ticketNames.get(id)).join(", ");
    const level = sales.levelOf(seat);
    parts.push("open", level ? `${level.name}: ${names}` : names);
  }
  return parts.filter(Boolean).join(" · ");
}

function zoneText({ sales, event }, section) {
  const pool = sales.poolOf(section);
  if (!pool) return ["not on sale"];
  const shared = pool.zones.filter((zone) => zone.id !== section.id).map((zone) => zone.name);
  return [
    shared.length ? `one total with ${listed(shared)}` : "",
    `${soldOf(pool.sold, pool.capacity)} standing sold`,
    moneyTexts(pool.money, event).join(" and "),
    pool.left == null ? "" : `${num(pool.left)} left`,
  ];
}

// "Orchestra · 120 of 200 sold · $6,000 · 70 left". `label` is the plain name of a zone that has its total written on it.
export function sectionText({ sales, event, found }, section) {
  const tally = sales.sections.get(section.id);
  const parts = isStanding(section)
    ? zoneText({ sales, event }, section)
    : tally
      ? [`${soldOf(tally.sold, tally.seats)} sold`, moneyTexts(tally.money, event).join(" and "), `${num(tally.open)} left`, extrasText(tally)]
      : ["no seats"];
  if (found) parts.push(`${num(found.inSection(section))} match`);
  return [section.label || section.name || "Section", ...parts].filter(Boolean).join(" · ");
}

// The same numbers for the chart's list for screen readers, which reads "Orchestra: 70 seats available, 120 sold for $6,000".
export function sectionListing({ sales, event, found }, section) {
  const standing = isStanding(section);
  const pool = standing ? sales.poolOf(section) : null;
  const tally = standing ? pool : sales.sections.get(section.id);
  if (!tally) return standing ? { unit: "place" } : {};
  const notes = [`${num(tally.sold)} sold for ${moneyTexts(tally.money, event).join(" and ")}`];
  if (standing && pool.zones.length > 1) notes.push(`counted together for ${zoneNames(pool)}`);
  if (standing && pool.left == null) notes.push("no capacity set");
  if (!standing) notes.push(extrasText(tally));
  if (found) notes.push(`${num(found.inSection(section))} match your search`);
  // The chart greys out a section with 0 available, which would hide the ones that sold out; leaving it out still reads as 0.
  return { available: (standing ? tally.left : tally.open) || undefined, unit: standing ? "place" : undefined, price: notes.filter(Boolean).join(", ") };
}

// One row per section, and one per standing total, for the key: [{ key, section, tally }] or [{ key, pool }].
export function salesBySection(sales, sections) {
  const pools = new Set();
  const rows = [];
  for (const section of [...sections].sort((a, b) => natural(a.name, b.name))) {
    if (!isStanding(section)) {
      if (sales.sections.has(section.id)) rows.push({ key: section.id, section, tally: sales.sections.get(section.id) });
      continue;
    }
    const pool = sales.poolOf(section);
    if (!pool || pools.has(pool)) continue;
    pools.add(pool);
    rows.push({ key: pool.key, pool });
  }
  return [...rows.filter((row) => !row.pool), ...rows.filter((row) => row.pool)];
}

// The group most of a section's seats are in.
export function mainGroup(sales, sectionId) {
  let best = [null, 0];
  for (const entry of sales.sections.get(sectionId)?.groups || []) if (entry[1] > best[1]) best = entry;
  return sales.groups.find((group) => group.key === best[0]) || null;
}

// How much of a section or zone has sold, from 0 to 1.
export function soldShare(sales, section) {
  const tally = isStanding(section) ? sales.poolOf(section) : sales.sections.get(section.id);
  const all = tally?.seats ?? tally?.capacity;
  return all ? Math.min(1, tally.sold / all) : 0;
}

// A colour `share` of the way from one hex to another.
export function mix(from, to, share) {
  const at = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(at(from, i) + (at(to, i) - at(from, i)) * share).toString(16).padStart(2, "0")).join("")}`;
}
