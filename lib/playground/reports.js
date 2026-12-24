// Sample figures for the public demo's Analytics and Overview screens. Only the playground's client reads this;
// in the app the same calls are the report functions in supabase/migrations/20261224030001 to 030003.

const DAY = 86_400_000;
const CUR = "usd";
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const ago = (days) => iso(Date.now() - days * DAY);
const wave = (i, seed) => 0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + seed));
const sum = (rows, pick) => rows.reduce((n, r) => n + pick(r), 0);
const round = Math.round;

// [name, days from today, capacity, tickets sold, share that came, average price, days on sale]
const EVENTS = [
  ["Halcyon Creative Summit", 24, 1200, 742, 0, 210, 60],
  ["Launch Night", 10, 450, 393, 0, 38, 35],
  ["Summer Sessions", -38, 600, 509, 0.86, 92, 60],
  ["Brand Systems Workshop", -12, 80, 72, 0.93, 240, 40],
];

function build() {
  return EVENTS.map(([name, offset, capacity, tickets, came, price, span], n) => {
    const weights = Array.from({ length: span }, (_, i) => wave(i, n) * (0.6 + i / span));
    const all = sum(weights, (w) => w);
    const days = weights.map((w, i) => {
      const sold = round((w / all) * tickets);
      return { day: ago(span - 1 - i - Math.min(0, offset)), tickets: sold, orders: Math.ceil(sold / 1.6), gross: sold * price, net: round(sold * price * 0.976) };
    });
    const of = (k) => sum(days, (d) => d[k]);
    const sold = of("tickets");
    const status = offset > 0 ? "On Sale" : "Ended";
    return { id: `sample-${n + 1}`, name, status, date: ago(-offset), capacity, days, sold, orders: of("orders"), gross: of("gross"), net: of("net"), came: round(sold * came), started: offset <= 0 };
  });
}

const chosen = (args) => build().filter((e) => !args.p_event || e.id === args.p_event);
const from = (args) => (args.p_days ? ago(args.p_days - 1) : null);
const range = (args) => ({ zone: "Europe/Lisbon", today: ago(0), from: from(args) || ago(100), to: ago(0) });
// [[name, share]] of a total, as { name, [field]: n }.
const split = (total, shares, field) => shares.map(([name, share]) => ({ name, [field]: round(total * share) }));
const base = (e) => ({ id: e.id, name: e.name, status: e.status, date: e.date, capacity: e.capacity });
const moneyOf = (e) => ({ currency: CUR, gross: e.gross, refunded: e.gross - e.net, net: e.net });

function sales(args) {
  const start = from(args);
  const events = chosen(args).map((e) => {
    const days = e.days.filter((d) => !start || d.day >= start);
    const of = (k) => sum(days, (d) => d[k]);
    return { ...e, days, sold: of("tickets"), orders: of("orders"), gross: of("gross"), net: of("net") };
  });
  const of = (k) => sum(events, (e) => e[k]);
  const byDay = new Map();
  for (const d of events.flatMap((e) => e.days)) {
    const row = byDay.get(d.day) || { day: d.day, currency: CUR, gross: 0, net: 0, orders: 0, tickets: 0 };
    for (const k of ["gross", "net", "orders", "tickets"]) row[k] += d[k];
    byDay.set(d.day, row);
  }
  return {
    range: range(args),
    money: [{ ...moneyOf({ gross: of("gross"), net: of("net") }), tax: 0, tax_kept: 0, orders: of("orders"), paid: of("orders") }],
    orders: of("orders"),
    allOrders: of("orders") + 9,
    cancelled: 9,
    refundedOrders: 14,
    tickets: of("sold"),
    previous: null,
    series: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    ticketTypes: split(of("sold"), [["Standard", 0.52], ["Early bird", 0.27], ["Student", 0.13], ["VIP", 0.08]], "tickets"),
    events: events.map((e) => ({ ...base(e), ...moneyOf(e), deleted: false, orders: e.orders, tickets: e.sold, held: e.sold })),
    instalments: [],
    test: { orders: 0, money: [] },
  };
}

function attendance(args) {
  const start = from(args);
  const events = chosen(args).filter((e) => !start || e.date >= start);
  const past = events.filter((e) => e.started);
  const expected = sum(past, (e) => e.sold);
  const came = sum(past, (e) => e.came);
  const people = (shares) => (came ? split(came, shares, "people") : []);
  return {
    range: range(args),
    expected: sum(events, (e) => e.sold),
    arrived: came,
    extra: 0,
    measured: { events: past.length, expected, came },
    noShows: { events: past.length, people: expected - came },
    curve: came ? [0.05, 0.12, 0.2, 0.24, 0.17, 0.11, 0.07, 0.04].map((s, i) => ({ minute: 1020 + i * 15, people: round(came * s) })) : [],
    gates: people([["Main entrance", 0.66], ["Side gate", 0.24], ["VIP", 0.1]]),
    methods: people([["qr", 0.82], ["search", 0.13], ["kiosk", 0.05]]),
    events: events.map((e) => ({ ...base(e), expected: e.sold, came: e.came, extra: 0, started: e.started, over: e.started })),
  };
}

function portfolio(args) {
  const start = from(args);
  const events = build().filter((e) => !start || e.date >= start);
  return {
    range: range(args),
    count: events.length,
    test: 0,
    money: events.length ? [moneyOf({ gross: sum(events, (e) => e.gross), net: sum(events, (e) => e.net) })] : [],
    events: events.map((e, i) => ({ ...base(e), tickets: e.sold, orders: e.orders, expected: e.sold, came: e.came, extra: 0, started: e.started, buyers: e.orders, returning: round(e.orders * (0.12 + i * 0.05)), money: [moneyOf(e)] })),
  };
}

function live() {
  const now = Date.now();
  return {
    at: new Date(now).toISOString(),
    events: [{ id: "sample-2", name: "Launch Night", capacity: 450, inside: 212 }],
    minutes: Array.from({ length: 30 }, (_, i) => ({ at: new Date(now - (29 - i) * 60_000).toISOString(), arrivals: round(9 * wave(i, 2)), orders: i % 7 === 3 ? 1 : 0 })),
    money: [{ currency: CUR, gross: 1140, net: 1140 }],
    orders: 19,
    tickets: 30,
    test: 0,
    ticketTypes: [{ name: "Standard", tickets: 22 }, { name: "Test ride", tickets: 8 }],
  };
}

// [channel, source, share of visits, share that booked]
const SOURCES = [["Direct", "Direct", 0.29, 0.07], ["Search", "Google", 0.26, 0.09], ["Social", "Instagram", 0.21, 0.04], ["Email", "newsletter", 0.14, 0.13], ["Other websites", "designweekly.example", 0.1, 0.06]];

function visits(args) {
  const days = Math.min(args.p_days || 45, 45);
  const scale = args.p_event ? 0.4 : 1;
  const perDay = Array.from({ length: days }, (_, i) => ({ day: ago(days - 1 - i), visits: round(190 * wave(i, 1) * scale) }));
  const total = sum(perDay, (d) => d.visits);
  const sources = SOURCES.map(([channel, source, share, rate]) => {
    const n = round(total * share);
    const done = round(n * rate);
    return { channel, source, visits: n, visitors: round(n * 0.86), views: round(n * 1.4), checkout: round(n * rate * 2.4), payment: round(n * rate * 1.4), done, money: [{ currency: CUR, net: done * 118 }] };
  });
  const totals = Object.fromEntries(["visits", "views", "checkout", "payment", "done"].map((k) => [k, sum(sources, (s) => s[k])]));
  const part = (row, share) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, round(v * share)]));
  return {
    range: range(args),
    since: new Date(Date.now() - 45 * DAY).toISOString(),
    views: totals.views,
    visits: totals.visits,
    visitors: sum(sources, (s) => s.visitors),
    steps: { visit: totals.visits, checkout: totals.checkout, payment: totals.payment, done: totals.done },
    previous: null,
    money: [{ currency: CUR, gross: totals.done * 118, net: totals.done * 118, orders: totals.done }],
    sources,
    campaigns: [{ name: "summit-early", source: "newsletter", visits: round(total * 0.09), done: round(total * 0.012) }],
    channels: perDay.flatMap((d) => SOURCES.map(([channel, , share]) => ({ day: d.day, channel, visits: round(d.visits * share) }))),
    devices: [["phone", 0.63, 0.5], ["computer", 0.33, 0.46], ["tablet", 0.04, 0.04]].map(([name, a, b]) => ({ name, visits: round(total * a), done: round(totals.done * b) })),
    countries: [["PT", 0.41], ["ES", 0.19], ["NL", 0.16], ["GB", 0.13], ["US", 0.11]].map(([code, s]) => ({ code, visits: round(total * s) })),
    events: chosen(args).slice(0, 2).map((e, i) => ({ id: e.id, name: e.name, ...part(totals, args.p_event ? 1 : i ? 0.35 : 0.65) })),
  };
}

function engagement(args) {
  const days = Array.from({ length: 21 }, (_, i) => ago(58 - i));
  const kinds = [["chat", 60], ["board", 9], ["poll", 26], ["session", 31]];
  const series = days.flatMap((day, i) => kinds.map(([kind, n]) => ({ day, kind, count: round(n * wave(i, n)) })));
  return {
    range: range(args),
    totals: Object.fromEntries(kinds.map(([kind]) => [kind, sum(series.filter((s) => s.kind === kind), (s) => s.count)])),
    previous: null,
    series,
    hours: [4, 5, 6].flatMap((dow) => Array.from({ length: 9 }, (_, i) => ({ dow, hour: 14 + i, count: round(60 * wave(i, dow)) }))),
    polls: [{ id: "p1", name: "Which talk next?", module: "poll", status: "Closed", people: 214 }, { id: "p2", name: "Best set of the night", module: "poll", status: "Closed", people: 168 }],
    channels: [{ name: "Lobby", event: "Summer Sessions", messages: 640 }, { name: "Speakers' corner", event: "Summer Sessions", messages: 212 }],
    sessions: [{ name: "Opening talk", event: "Summer Sessions", people: 301 }, { name: "Motion workshop", event: "Summer Sessions", people: 118 }],
    rooms: [{ name: "Main stage live", people: 96, minutes: 4200 }],
  };
}

function sponsors() {
  const row = (name, sponsorship, booth, leads) => ({ event_id: "sample-3", event: "Summer Sessions", currency: CUR, name, sponsorship, pending: 0, booth, spots: "Gold", leads });
  return {
    range: { zone: "Europe/Lisbon" },
    count: 4,
    sponsors: [row("Kestrel Bikes", 12000, 1500, 184), row("Tidal Digital", 6000, 900, 97), row("Lumio Labs", 6000, 0, 62), row("Fieldnote Press", 2500, 600, 41)],
    money: [{ currency: CUR, confirmed: 26500, pending: 3000, booths: 3000 }],
    leads: 384,
    series: [120, 150, 114].map((leads, i) => ({ day: ago(38 - i), leads })),
    spots: { total: 8, filled: 4 },
    enquiries: { total: 11, won: 4 },
  };
}

function audience(args) {
  const people = sum(chosen(args), (e) => e.sold);
  const answered = round(people * 0.7);
  const question = (label, shares) => ({ label, answered, answers: shares.map(([answer, s]) => ({ answer, people: round(answered * s) })) });
  return {
    people,
    guests: round(people * 0.66),
    returning: round(people * 0.17),
    questions: [
      question("Age", [["25 to 34", 0.42], ["35 to 44", 0.27], ["18 to 24", 0.19], ["45 or more", 0.12]]),
      question("What do you do?", [["Designer", 0.46], ["Developer", 0.21], ["Marketing", 0.2], ["Student", 0.13]]),
    ],
    locations: split(people, [["Lisbon", 0.3], ["Porto", 0.12], ["Amsterdam", 0.09], ["Madrid", 0.07]], "people"),
    companies: [{ name: "Northbound Agency", people: 12 }, { name: "Studio Ondas", people: 8 }],
    parties: [0.58, 0.29, 0.08, 0.05].map((s, i) => ({ size: i + 1, bookings: round(people * s * 0.7) })),
    lead: [0.03, 0.06, 0.12, 0.17, 0.27, 0.24, 0.11].map((s, bucket) => ({ bucket, tickets: round(people * s) })),
  };
}

const pace = () => ({
  events: build().filter((e) => !e.started).map((e) => ({ ...base(e), today: ago(0), currency: CUR, days: e.days.filter((d) => d.tickets).map((d) => ({ day: d.day, currency: CUR, tickets: d.tickets, orders: d.orders, net: d.net })) })),
});

function overview() {
  const events = build();
  const sinceMonday = (new Date().getUTCDay() + 6) % 7;
  const weeks = Array.from({ length: 12 }, (_, i) => ago(sinceMonday + (11 - i) * 7));
  const trend = events.flatMap((e) =>
    weeks.flatMap((week, i) => {
      const days = e.days.filter((d) => d.day >= week && (i === 11 || d.day < weeks[i + 1]));
      const tickets = sum(days, (d) => d.tickets);
      return tickets ? [{ event: e.id, week, kind: "tickets", currency: "", value: tickets }, { event: e.id, week, kind: "revenue", currency: CUR, value: sum(days, (d) => d.net) }] : [];
    }),
  );
  const span = (a, b) => {
    const rows = events.flatMap((e) => e.days).filter((d) => d.day > ago(a) && d.day <= ago(b));
    return { signups: sum(rows, (d) => d.tickets), rsvps: 0, arrived: 0, money: [{ currency: CUR, net: sum(rows, (d) => d.net) }] };
  };
  const all = (k) => sum(events, (e) => e[k]);
  return {
    zone: "Europe/Lisbon",
    today: ago(0),
    signups: all("sold"),
    expected: all("sold"),
    arrived: all("came"),
    money: [{ currency: CUR, gross: all("gross"), net: all("net") }],
    test: 0,
    spans: { now: span(30, 0), before: span(60, 30) },
    weeks,
    trend,
    mix: events.flatMap((e) => split(e.sold, [["Standard", 0.6], ["Early bird", 0.28], ["VIP", 0.12]], "tickets").map((t) => ({ event: e.id, ...t }))),
    waitlist: { people: 23, events: 1 },
    refunds: 3,
    disputes: 1,
    events: events.map((e) => ({ ...base(e), upcoming: !e.started, started: e.started, tickets: e.sold, week: sum(e.days.filter((d) => d.day > ago(7)), (d) => d.tickets), expected: e.sold, came: e.came, arrived: e.came, money: [{ currency: CUR, net: e.net }] })),
  };
}

const REPORTS = {
  report_sales: sales,
  report_attendance: attendance,
  report_portfolio: portfolio,
  report_live: live,
  report_visits: visits,
  report_engagement: engagement,
  report_sponsors: sponsors,
  report_audience: audience,
  report_pace: pace,
  report_overview: overview,
  report_schedule: () => [],
};

export const reportHandlers = Object.fromEntries(Object.entries(REPORTS).map(([name, run]) => [name, ({ args }) => run(args || {})]));
