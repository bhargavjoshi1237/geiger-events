export function groupTickets(event, tickets) {
  const groups = Array.isArray(event.ticketGroups) ? [...event.ticketGroups] : [];
  if (!groups.length) return null;
  groups.sort(
    (a, b) =>
      (a.rank ?? 1) - (b.rank ?? 1) || (a.name || "").localeCompare(b.name || ""),
  );
  const idSet = new Set(groups.map((g) => g.tierId));
  const sections = groups
    .map((g) => ({ ...g, items: tickets.filter((t) => t.groupId === g.tierId) }))
    .filter((s) => s.items.length);
  const ungrouped = tickets.filter((t) => !t.groupId || !idSet.has(t.groupId));
  if (!sections.length) return null;
  return { sections, ungrouped };
}

export function buildTickets(event, resolved) {
  const source =
    Array.isArray(resolved) && resolved.length
      ? resolved
      : Array.isArray(event.tickets) && event.tickets.length
        ? event.tickets
        : null;
  if (source) {
    const groupById = new Map(
      (Array.isArray(event.tickets) ? event.tickets : []).map((t) => [t.id, t.groupId ?? null]),
    );
    // The event's own copy carries dynamic pricing, so its price wins.
    const priceById = new Map((Array.isArray(event.tickets) ? event.tickets : []).map((t) => [t.id, t.price]));
    const releasesById = new Map(
      (Array.isArray(event.tickets) ? event.tickets : []).map((t) => [
        t.id,
        Array.isArray(t.releases) ? t.releases : [],
      ]),
    );
    return source
      .filter((t) => (t.rules?.visibility || "public") !== "hidden")
      .map((t) => ({
        id: t.id ?? null,
        name: t.name || "Ticket",
        price: Number(priceById.get(t.id) ?? t.price) || 0,
        qty: Number(t.qty) || 0,
        note: t.description || "",
        ticketTypeId: t.ticketTypeId ?? null,
        groupId: t.groupId ?? groupById.get(t.id) ?? null,
        // The checkout offers a code box only on a ticket that lists codes.
        discountIds: Array.isArray(t.discountIds) ? t.discountIds : [],
        // Batched releases ride on the ticket entry; the RPC already merges
        // them (ord.t || rules), but buildTickets must not drop them — the
        // storefront resolves on-sale tranches from this array.
        releases: Array.isArray(t.releases) ? t.releases : releasesById.get(t.id) || [],
        rules: t.rules && typeof t.rules === "object" ? t.rules : {},
        discountIds: Array.isArray(t.discountIds) ? t.discountIds : [],
      }));
  }
  // No tickets set up: take free sign-ups, unless the event has sold tickets before. Never guess a price.
  if (event.revenue > 0 || event.hasSales) return [];
  const note = event.type === "Online" ? "Online access link sent on registration" : "Reserve your place";
  return [{ name: "Free registration", price: 0, note }];
}

export function seatLabelSummary(seats, sections) {
  if (!seats?.length) return "";
  const sectionName = new Map((sections || []).map((s) => [s.id, s.name]));
  const groups = new Map();
  for (const seat of seats) {
    const key = `${seat.sectionId}|${seat.rowLabel}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(seat.seatLabel);
  }
  return [...groups.entries()]
    .map(([key, labels]) => {
      const [sectionId, rowLabel] = key.split("|");
      const nums = labels.map((l) => Number(l)).filter((n) => Number.isFinite(n));
      const consecutive =
        nums.length === labels.length &&
        nums.length > 1 &&
        Math.max(...nums) - Math.min(...nums) === nums.length - 1;
      const seatPart = consecutive
        ? `Seats ${Math.min(...nums)}-${Math.max(...nums)}`
        : `Seat${labels.length > 1 ? "s" : ""} ${labels.join(", ")}`;
      const name = sectionName.get(sectionId);
      return [name, rowLabel ? `Row ${rowLabel}` : null, seatPart]
        .filter(Boolean)
        .join(" · ");
    })
    .join("  |  ");
}
