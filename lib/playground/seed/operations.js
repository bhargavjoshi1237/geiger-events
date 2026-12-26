// Everything around the events themselves: ticket catalogue, memberships, stock, campaigns, ads, automations, programme and community.

import { PEOPLE, personId } from "../cast.js";
import { EVENT, VENUE, VENUES } from "./catalog.js";
import { GUESTS } from "./people.js";
import { PROJECT_ID, dateOnly, daysAgo, daysFromNow, hoursAgo, noise, pick, sid } from "./helpers.js";

const day = (offset) => dateOnly(daysFromNow(offset));

const owned = (kind, n, age) => ({
  id: sid(kind, n), project_id: PROJECT_ID, created_by: personId(1 + (n % PEOPLE.length)),
  created_at: daysAgo(age), updated_at: daysAgo(Math.min(age, 1 + (n % 9))), deleted_at: null,
});

// Rows for the shared record tables, numbered in order so ids stay stable.
function records(kind, groups, toRow) {
  let n = 0;
  return Object.entries(groups).flatMap(([module, list]) => list.map((entry) => {
    n += 1;
    return { ...owned(kind, n, 20 + ((n * 7) % 160)), module, metadata: {}, ...toRow(entry) };
  }));
}

function ticketingSeed() {
  const types = [
    ["Standard pass", { minPerOrder: 1, maxPerOrder: 8, refund: { refundable: true, cutoffDays: 14, feeHandling: "absorb" } }],
    ["Early bird pass", { minPerOrder: 1, maxPerOrder: 4, sales: { mode: "window", startAt: daysAgo(90), endAt: daysAgo(66) } }],
    ["Day pass", { minPerOrder: 1, maxPerOrder: 6 }],
    ["Student pass", { minPerOrder: 1, maxPerOrder: 1 }],
    ["VIP pass", { minPerOrder: 1, maxPerOrder: 2, reservedSeating: true }],
    ["Livestream pass", { minPerOrder: 1, maxPerOrder: 1 }],
    ["Guest list", { minPerOrder: 1, maxPerOrder: 2, visibility: "hidden", accessCode: { enabled: true, code: "FRIENDS" } }],
  ];
  const base = { minPerOrder: 1, maxPerOrder: 0, refund: { refundable: false, cutoffDays: 7, feeHandling: "absorb" }, sales: { mode: "always", startAt: "", endAt: "" }, visibility: "public", onSaleAt: "", accessCode: { enabled: false, code: "" }, reservedSeating: false, questionIds: [] };
  const coupon = (code, value, extra = {}) => ({ code, discountType: "percent", value, usageLimit: 0, applyPer: "order", maxDiscount: null, minQty: null, maxQty: null, validFrom: "", validUntil: "", rules: [], ...extra });
  const plans = [
    ["Studio Friends", { price: 120, billingPeriod: "yearly", discountPercent: 15, applyToAllEvents: true, benefits: ["15% off every ticket", "Members' evening each season", "Early access to workshops"], description: "For regulars who come to most of our events." }],
    ["Creative Circle", { price: 29, billingPeriod: "monthly", discountPercent: 20, applyToAllEvents: true, benefits: ["20% off every ticket", "One workshop seat a quarter", "Recordings library"], description: "For working creatives who want the workshops too." }],
    ["Patron", { price: 900, billingPeriod: "yearly", discountPercent: 30, applyToAllEvents: true, benefits: ["Two VIP summit passes", "Speaker dinner", "Private studio tour"], description: "Keeps the student programme running." }],
  ];
  const groups = {
    ticket_type: types.map(([name, c]) => ({ kind: "ticket", name, config: { ...base, ...c } })),
    tier: [["Early", "emerald", "First release at the lowest price."], ["General", "slate", "The main release."], ["Final", "amber", "Last places before the doors open."], ["VIP", "violet", "Front rows, dinner and the studio tour."]]
      .map(([name, color, description], i) => ({ kind: "tier", name, config: { rank: i + 1, color, description } })),
    discount: [
      { kind: "coupon", name: "Halcyon newsletter", config: coupon("HALCYON15", 15, { usageLimit: 200 }) },
      { kind: "coupon", name: "Alumni", config: coupon("ALUMNI20", 20) },
      { kind: "coupon", name: "Team booking", config: coupon("TEAMLX", 10, { minQty: 5 }) },
      { kind: "coupon", name: "Partner studios", config: coupon("PARTNER25", 25, { usageLimit: 60 }) },
    ],
    bundle: [
      { kind: "bundle", name: "Bring a colleague", config: { items: [{ ticketTypeId: sid("ticketRecord", 1), qty: 2 }], pricingMode: "fixed", price: 690, description: "Two standard passes for less than the price of two." } },
      { kind: "bundle", name: "Summit + livestream", config: { items: [{ ticketTypeId: sid("ticketRecord", 1), qty: 1 }, { ticketTypeId: sid("ticketRecord", 6), qty: 1 }], pricingMode: "fixed", price: 415, description: "Be there, then watch it all again." } },
    ],
    membership: plans.map(([name, c]) => ({ kind: "plan", name, config: { posterUrl: "", ...c } })),
  };
  const ticketing_records = records("ticketRecord", groups, (e) => ({ kind: e.kind, name: e.name, active: true, config: e.config }));
  const memberships = ticketing_records.filter((r) => r.module === "membership");
  const membership_members = GUESTS.slice(0, 86).map((g, i) => {
    const plan = memberships[i % 11 === 0 ? 2 : i % 3 === 0 ? 1 : 0];
    const age = 2 + Math.round(noise(i * 9) * 300);
    return {
      ...owned("membership", i + 1, age), membership_id: plan.id, name: g.name, email: g.email, status: i % 19 === 18 ? "Expired" : "Active",
      started_at: daysAgo(age), expires_at: i % 19 === 18 ? daysAgo(3) : daysFromNow(365 - age), metadata: { planName: plan.name },
    };
  });
  return { ticketing_records, membership_members };
}

function inventorySeed() {
  const ITEMS = [
    ["TEE-SUM26", "Summit tee", "Merch", 9, 32, 412, 80], ["TOTE-01", "Canvas tote", "Swag", 3.2, 18, 860, 150], ["MUG-ATL", "Atlas enamel mug", "Merch", 5.5, 22, 134, 60],
    ["BDG-STD", "Badge and lanyard", "Badges & Credentials", 0.9, 0, 2140, 400], ["WB-VIP", "VIP wristband", "Badges & Credentials", 0.4, 0, 96, 100], ["SGN-WAY", "Wayfinding sign", "Print & Signage", 24, 0, 38, 10],
    ["NTB-A5", "A5 notebook", "Swag", 2.8, 14, 740, 200], ["WTR-500", "Water bottle", "Food & Beverage", 0.35, 2, 1880, 500], ["MIC-WL", "Wireless microphone", "Equipment", 180, 0, 14, 4], ["PST-A2", "Summit poster", "Merch", 1.6, 20, 265, 50],
  ];
  const inventory_items = ITEMS.map(([sku, name, category, cost, price, onHand, reorder], i) => ({
    ...owned("item", i + 1, 120 - i * 6), parent_id: null, sku, name, variant_label: "", category, description: "", image_url: "",
    unit_cost: cost, unit_price: price, currency: "USD", reorder_point: reorder, on_hand: onHand, active: true, config: {},
  }));
  const PLAN = [[1, "summit", 600, 0, "Reserved"], [2, "summit", 1200, 0, "Reserved"], [4, "summit", 1300, 0, "Planned"], [7, "summit", 400, 0, "Reserved"], [2, "solace", 320, 318, "Closed"], [8, "solace", 900, 872, "Closed"], [4, "kestrel", 450, 0, "Reserved"], [3, "atlasLab", 36, 36, "Closed"], [7, "brandWorkshop", 38, 36, "Issued"]];
  const inventory_allocations = PLAN.map(([item, event, planned, issued, status], i) => ({
    ...owned("allocation", i + 1, 30 - i), item_id: sid("item", item), event_id: EVENT[event], planned_qty: planned, issued_qty: issued, status,
    issuance: "internal", ticket_ids: [], qty_per_attendee: 1, purchasable_id: "", notes: "", config: {},
  }));
  const MOVES = ["receive", "issue", "receive", "adjust", "issue", "return", "receive", "issue", "waste", "receive"];
  const inventory_movements = Array.from({ length: 34 }, (_, i) => {
    const kind = MOVES[i % MOVES.length];
    const size = 6 + Math.round(noise(i * 3 + 1) * 180);
    return {
      id: sid("movement", i + 1), project_id: PROJECT_ID, item_id: sid("item", 1 + ((i * 3) % ITEMS.length)), allocation_id: null,
      event_id: kind === "issue" || kind === "return" ? pick([EVENT.solace, EVENT.atlasLab, EVENT.brandWorkshop], i) : null, kind,
      qty: kind === "issue" ? -size : kind === "waste" ? -4 : kind === "adjust" ? 3 : size, reason: "", note: "", reference: kind === "receive" ? `PO-${1040 + (i % 5)}` : "",
      created_by: personId(1 + (i % PEOPLE.length)), created_at: hoursAgo(5 + i * 31),
    };
  });
  const inventory_suppliers = [["Porto Print Works", "Rita Lopes", 7], ["Tejo Textiles", "Hugo Martins", 14], ["Brightline Badges", "Ellen Park", 10], ["Casa da Água", "Miguel Sousa", 3]].map(([name, contact, lead], i) => ({
    ...owned("supplier", i + 1, 200 - i * 20), name, contact_name: contact, email: `orders@${name.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}.example`, phone: "", website: "", lead_time_days: lead, notes: "", config: {},
  }));
  const POS = [[2, "Received", 1, 600, 9], [1, "Received", 10, 300, 1.6], [3, "Partial", 4, 2500, 0.9], [2, "Ordered", 2, 900, 3.2], [4, "Ordered", 8, 2400, 0.35]];
  const inventory_purchase_orders = POS.map(([supplier, status, item, qty, cost], i) => ({
    ...owned("purchaseOrder", i + 1, 44 - i * 8), supplier_id: sid("supplier", supplier), code: `PO-${1040 + i}`, status, ordered_at: day(-(44 - i * 8)), expected_at: day(i * 5 - 18),
    received_at: status === "Received" ? day(i * 5 - 18) : null, currency: "USD", total: Math.round(qty * cost * 100) / 100, notes: "", config: {},
    lines: [{ itemId: sid("item", item), name: ITEMS[item - 1][1], qty, unitCost: cost, received: status === "Received" ? qty : status === "Partial" ? 1600 : 0 }],
  }));
  return { inventory_items, inventory_allocations, inventory_movements, inventory_suppliers, inventory_purchase_orders };
}

function campaignsSeed() {
  const SENT = [
    ["Summit line-up is here", "newsletter", "sent", 3, "summit", 4820, 0.58, 0.19], ["You're invited: Kestrel Aero launch night", "invite", "sent", 8, "kestrel", 640, 0.71, 0.38], ["Solace sessions: what to know before you come", "reminder", "sent", 20, "solace", 512, 0.83, 0.31],
    ["This month at Halcyon", "newsletter", "sent", 26, null, 4610, 0.52, 0.14], ["Atlas packaging lab: your seat", "reminder", "sent", 13, "atlasLab", 36, 0.94, 0.61], ["Private dinner for Meridian", "invite", "sent", 5, "meridian", 33, 0.88, 0.55],
    ["Two weeks to the summit", "reminder", "scheduled", -10, "summit", 0, 0, 0], ["Meetup tomorrow", "reminder", "scheduled", -2, "meetupOct", 0, 0, 0], ["Workshop season opens", "newsletter", "scheduled", -6, null, 0, 0, 0], ["Year in review", "newsletter", "draft", 0, null, 0, 0, 0],
  ];
  const campaigns = SENT.map(([name, type, status, age, event, recipients, open, click], i) => {
    const delivered = Math.round(recipients * 0.985);
    return {
      ...owned("campaign", i + 1, Math.max(age, 0) + 2), name, channel: "email", type, status, segment_id: null, event_id: event ? EVENT[event] : null,
      scheduled_at: status === "draft" ? null : daysAgo(age), sent_at: status === "sent" ? daysAgo(age) : null,
      content: { subject: name, previewText: "", body: `Hi {{first_name}},\n\n${name}.\n\nSee you there,\nThe Halcyon events team`, templateId: "", sequenceId: "" },
      ab: { enabled: false, metric: "opens", split: 50, variantB: { subject: "", body: "" }, winner: "" }, metadata: {},
      metrics: { recipients, delivered, opened: Math.round(delivered * open), clicked: Math.round(delivered * click), bounced: recipients - delivered, unsubscribed: Math.round(recipients * 0.002) },
    };
  });
  const step = (n, delayDays, subject) => ({ id: `s${n}`, channel: "email", delayDays, subject, body: `Hi {{first_name}},\n\n${subject}.` });
  const campaign_assets = records("campaignAsset", {
    template: [["Event announcement", "announcement"], ["Personal invite", "invite"], ["Day-before reminder", "reminder"], ["Order receipt", "receipt"], ["Monthly newsletter", "general"]]
      .map(([name, category]) => ({ kind: "template", name, config: { subject: name, previewText: "From the Halcyon events team", body: `Hi {{first_name}},\n\nHere is everything you need to know.`, category } })),
    sequence: [
      { kind: "sequence", name: "Welcome a new attendee", config: { trigger: "registration", steps: [step(1, 0, "You're in"), step(2, 3, "Plan your day"), step(3, 7, "Meet the speakers")] } },
      { kind: "sequence", name: "After the event", config: { trigger: "date", steps: [step(1, 1, "Thank you for coming"), step(2, 4, "Photos and recordings"), step(3, 14, "What's next at Halcyon")] } },
    ],
  }, (e) => ({ kind: e.kind, name: e.name, active: true, config: e.config }));
  const ad = (name, platform, objective, status, spend, impressions, clicks, conversions) => ({ name, status, config: { platform, objective, startDate: day(-28), endDate: day(20), spend, impressions, clicks, conversions, notes: "" } });
  const advertising_records = records("advertising", {
    campaign: [
      ad("Summit: search", "google_ads", "Sales", "Active", 3200, 145000, 6200, 310), ad("Summit: past attendees", "google_ads", "Sales", "Active", 1800, 82000, 3900, 230),
      ad("Launch night reels", "meta_ads", "Awareness", "Active", 2600, 210000, 8100, 280), ad("Workshop feed ads", "meta_ads", "Traffic", "Active", 1400, 98000, 3600, 125), ad("Summer sessions", "meta_ads", "Awareness", "Paused", 900, 64000, 2100, 90),
    ],
    budget: [["Search, this month", "google_ads", 6000, 5000], ["Social, this month", "meta_ads", 6000, 4900]].map(([name, platform, amount, spent]) => ({ name, status: "Active", config: { platform, amount, spent, period: "Monthly", campaign: "" } })),
  }, (e) => ({ name: e.name, status: e.status, cover_url: null, config: e.config }));
  return { campaigns, campaign_assets, advertising_records };
}

function workflowsSeed() {
  const email = (subject) => ({ kind: "action", type: "send.email", config: { subject, template: "Welcome" } });
  const FLOWS = [
    ["VIP welcome on purchase", "ticket.purchased", [{ kind: "condition", type: "if.buyer_attribute", config: { attribute: "Is VIP" } }, email("Welcome, VIP!")], 53, "Active"],
    ["Thank everyone who checked in", "attendee.checked_in", [email("Thanks for coming")], 443, "Active"],
    ["Tag the waitlist", "waitlist.joined", [{ kind: "action", type: "tag.add", config: { tag: "Waitlisted" } }], 14, "Active"],
    ["Day-before reminder", "event.starting_soon", [email("See you tomorrow")], 612, "Active"],
    ["Follow up a failed payment", "payment.failed", [email("Your payment didn't go through"), { kind: "action", type: "staff.notify", config: { message: "Payment failed" } }], 9, "Active"],
    ["Ask for feedback", "attendee.checked_in", [email("How was it?")], 0, "Draft"],
  ];
  const workflows = FLOWS.map(([name, trigger, steps, runs, status], i) => ({
    ...owned("workflow", i + 1, 140 - i * 15), name, description: "", status, trigger, scope: "workspace", event_id: null, graph: {}, view_mode: "list", metadata: {},
    steps: [{ kind: "trigger", type: trigger, config: {} }, ...steps].map((s, k) => ({ id: `w${i + 1}s${k + 1}`, ...s })), run_count: runs, last_run_at: runs ? hoursAgo(2 + i * 5) : null,
  }));
  const workflow_runs = Array.from({ length: 48 }, (_, i) => {
    const w = workflows[i % 5];
    const failed = i % 23 === 22;
    const at = hoursAgo(1 + i * 3.4);
    return {
      id: sid("workflowRun", i + 1), workflow_id: w.id, project_id: PROJECT_ID, trigger: w.trigger, status: failed ? "Failed" : "Success", started_at: at, finished_at: at, duration_ms: 240 + Math.round(noise(i) * 900),
      steps_total: w.steps.length, steps_completed: failed ? 1 : w.steps.length, error: failed ? "The email address bounced" : "", context: {}, steps_log: [], metadata: {}, created_at: at, deleted_at: null,
    };
  });
  return { workflows, workflow_runs };
}

function programmeSeed() {
  const inEvent = { eventId: EVENT.summit, eventIds: [EVENT.summit], event: EVENT.summit };
  const SPEAKERS = [["Inês Carvalho", "Creative Director", "Halcyon Studio", "Brand"], ["Noah Lindqvist", "Head of Motion", "Fjord & Frame", "Motion"], ["Amara Osei", "Design Lead", "Orbit Audio", "Product"], ["Daichi Mori", "Founder", "Papercut Type", "Type"], ["Sofia Reyes", "Strategy Director", "Northbound", "Strategy"], ["Tom Achterberg", "Industrial Designer", "Kestrel Bikes", "Product"], ["Leila Haddad", "Illustrator", "Independent", "Illustration"], ["Pieter de Vries", "Launch Producer", "Kestrel Bikes", "Launches"]];
  const SESSIONS = [["Opening: make fewer things", 0, "Day 1", "09:30", "10:15", "Main Hall"], ["Motion with a reason", 1, "Day 1", "10:45", "11:30", "Main Hall"], ["Designing sound you can see", 2, "Day 1", "11:45", "12:30", "Print Room"], ["A typeface in a weekend", 3, "Day 1", "14:00", "15:30", "Studio 2"], ["Positioning before pixels", 4, "Day 1", "16:00", "16:45", "Main Hall"], ["Building the Aero", 5, "Day 2", "09:30", "10:15", "Main Hall"], ["Drawing for brands", 6, "Day 2", "10:45", "12:15", "Studio 2"], ["Launch night, minute by minute", 7, "Day 2", "14:00", "14:45", "Main Hall"], ["Closing panel", 0, "Day 2", "16:30", "17:15", "Main Hall"]];
  const conference_records = records("conference", {
    speaker: SPEAKERS.map(([name, title, company, topic], i) => ({ name, status: i === 6 ? "Invited" : "Confirmed", config: { ...inEvent, title, company, topics: [topic], email: `${name.split(" ")[0].toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}@speakers.example`, phone: "", featured: i < 3, bio: `${title} at ${company}.`, sessions: SESSIONS.filter((s) => s[1] === i).map((s) => s[0]) } })),
    session: SESSIONS.map(([name, who, day, startTime, endTime, room]) => ({ name, status: "Scheduled", config: { ...inEvent, speaker: SPEAKERS[who][0], day, startTime, endTime, room, track: SPEAKERS[who][3], description: "" } })),
    sponsor: [["Kestrel Bikes", "Platinum", 25000], ["Atlas Coffee Roasters", "Gold", 15000], ["Orbit Audio", "Gold", 15000], ["Papercut Type", "Silver", 7500], ["Solace Hotels", "Silver", 7500]].map(([name, tier, amount]) => ({ name, status: "Confirmed", config: { ...inEvent, tier, amount, benefits: ["Logo on stage", "Booth in the courtyard"], contactName: "", contactEmail: "", website: "", description: "" } })),
    package: [["Platinum", 25000, 2, 1], ["Gold", 15000, 4, 2], ["Silver", 7500, 8, 2]].map(([tier, price, slots, sold]) => ({ name: `${tier} partner`, status: "Available", config: { ...inEvent, tier, price, slots, sold, benefits: ["Logo on stage", "Booth", "Passes for your team"], description: "" } })),
    room: [["Main Hall", "Hybrid", 800], ["Print Room", "On-site", 180], ["Studio 2", "On-site", 60]].map(([name, kind, capacity]) => ({ name, status: "Scheduled", config: { ...inEvent, kind, capacity, location: "LX Factory", description: "" } })),
    paper: [["Colour systems that survive translation", "Ruth Adeyemi", "Accepted"], ["Teaching type to engineers", "Marco Bellini", "Accepted"], ["Sound as interface", "Hye-jin Oh", "Under review"], ["Packaging without plastic", "Clara Nunes", "Under review"], ["The unbranded brand", "Owen Price", "Waitlisted"]].map(([name, author, status]) => ({ name, status, config: { ...inEvent, author, track: "Design", abstract: `${name}, in twenty minutes.` } })),
    webinar: [["Designing for Launch: Lessons from Kestrel Aero", "Alex Rivera", 236, "Scheduled"], ["Brand systems, live Q&A", "Jonas Weber", 184, "Ended"], ["How we price workshops", "Maya Chen", 97, "Ended"]].map(([name, presenter, registered, status]) => ({ name, status, config: { eventId: EVENT.webinar, presenter, registered, capacity: 500, duration: "60 min", platform: "Zoom", requiresRegistration: true, description: "" } })),
    breakout: [["Pricing your work", "Roundtable", "Maya Chen", 14], ["Portfolio reviews", "Discussion", "Ava Johnson", 20], ["Meet a mentor", "Networking", "Priya Nair", 40]].map(([name, kind, facilitator, capacity]) => ({ name, status: "Open", config: { ...inEvent, kind, facilitator, capacity, duration: "25 min", topic: name, autoAssign: true, description: "" } })),
    sponsor_room: [["Kestrel test-ride lounge", "Kestrel Bikes"], ["Atlas tasting room", "Atlas Coffee Roasters"], ["Orbit listening booth", "Orbit Audio"]].map(([name, sponsor]) => ({ name, status: "Open", config: { ...inEvent, sponsor, description: "", reps: [] } })),
    backstage: [["Main Hall, day 1", "Standing by"], ["Main Hall, day 2", "Green room"]].map(([name, status]) => ({ name, status, config: { ...inEvent, speakers: [SPEAKERS[0][0], SPEAKERS[1][0]] } })),
    recording: [["Solace sessions: night one", "58:12"], ["Atlas packaging lab", "41:07"], ["Meetup: portfolio night", "1:12:40"]].map(([name, duration], i) => ({ name, status: "Published", config: { duration, recordedAt: day(-14 - i * 9), session: name, tags: ["Recap"], description: "", videoUrl: "" } })),
  }, (e) => ({ name: e.name, status: e.status, cover_url: null, starts_at: null, ends_at: null, config: e.config }));
  return { conference_records };
}

function communitySeed() {
  const community_records = records("community", {
    poll: [["Which workshop should we run next?", ["Type design", "Motion basics", "Packaging"], 312, "Live"], ["Best talk of the Solace sessions?", ["Friday", "Saturday", "Sunday"], 187, "Closed"], ["Vegan or vegetarian lunch?", ["Vegan", "Vegetarian", "Either"], 241, "Live"]]
      .map(([name, options, votes, status]) => ({ name, status, config: { options, votes } })),
    survey: [["Solace sessions feedback", 164, "Closed"], ["What should the summit cover?", 298, "Open"], ["Meetup check-in", 57, "Open"]]
      .map(([name, responses, status]) => ({ name, status, config: { responses, questions: ["How likely are you to come back?", "What did you enjoy most?", "What should we change?"] } })),
    announcement: [["Summit agenda is live", "Sent", "The full two-day agenda is up. Pick your workshops before they fill."], ["Doors move to 18:30", "Sent", "Meetup doors open half an hour early."], ["Livestream link", "Scheduled", "Your link to the main stage."]]
      .map(([name, status, body]) => ({ name, status, config: { channel: "Email", body, scheduledFor: status === "Scheduled" ? day(23) : "" } })),
  }, (e) => ({ name: e.name, status: e.status, cover_url: null, config: e.config }));
  return { community_records };
}

function placesSeed() {
  let n = 0;
  const ROOMS = [["Main Hall", "Ground", 32, 24, 7, 1], ["Print Room", "First", 18, 12, 4.2, 0.28], ["Studio 2", "First", 10, 8, 3.4, 0.1]];
  const venue_spaces = VENUES.filter((v) => v.id !== VENUE.online).flatMap((v, vi) => ROOMS.slice(0, 1 + (vi % 3)).map(([name, floor, w, l, h, share]) => {
    n += 1;
    const cap = Math.max(12, Math.round((v.standing || v.seated || 60) * share));
    return {
      ...owned("venueSpace", n, 200 - n * 5), venue_id: v.id, name, kind: "room", floor, width_m: w, length_m: l, height_m: h, unit: "m",
      capacities: { standing: cap, theatre: Math.round(cap * 0.8), banquet: Math.round(cap * 0.5), classroom: Math.round(cap * 0.4) }, description: "", sort_order: n, config: {},
      bookable: true, rate_hourly: Math.round(cap * 0.6), rate_half_day: Math.round(cap * 2.1), rate_full_day: Math.round(cap * 3.6), rate_currency: "USD", min_hours: 2, buffer_minutes: 30, opening_hours: {}, blackout_dates: [],
    };
  }));
  return { venue_spaces };
}

function teamSeed() {
  const ROLES = [["Owner", "Everything, including billing.", "violet"], ["Event manager", "Create and run events.", "emerald"], ["Door staff", "Scan tickets and look up guests.", "amber"], ["Finance", "Orders, refunds and payouts.", "slate"]];
  const checkin_staff_roles = [["Lead", ["scan", "lookup", "override"]], ["Scanner", ["scan", "lookup"]], ["Greeter", ["lookup"]]].map(([name, permissions], i) => ({
    ...owned("staffRole", i + 1, 90 - i), name, description: "", permissions, gates: [], members: [], metadata: {}, config: {},
  }));
  const project_members = PEOPLE.map((p, i) => ({
    ...owned("member", i + 1, 380 - i * 22), user_id: p.id, role_id: sid("role", i === 0 ? 1 : 2 + (i % 3)), status: "active", email: p.email, name: p.name, avatar_url: p.avatar_url,
    invited_by: personId(1), invited_at: daysAgo(381 - i * 22), joined_at: daysAgo(380 - i * 22), last_active_at: hoursAgo(1 + i * 4), metadata: {},
  }));
  const roles = ROLES.map(([name, description, color], i) => ({ ...owned("role", i + 1, 380), key: name.toLowerCase().replace(/ /g, "_"), name, description, color, permissions: [], is_system: i === 0, sort: i, metadata: {} }));
  return { roles, project_members, checkin_staff_roles };
}

export function operationsSeed() {
  return { ...ticketingSeed(), ...inventorySeed(), ...campaignsSeed(), ...workflowsSeed(), ...programmeSeed(), ...communitySeed(), ...placesSeed(), ...teamSeed() };
}
