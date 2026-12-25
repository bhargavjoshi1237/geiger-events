import { emailShell, escapeHtml as esc, paragraph } from "../sourcing/email.js";
import { csvText } from "./csv.js";
import { change, count, moneyChange, moneyList, percent } from "./figures.js";

// The words and the file of a scheduled report, from what the report functions in the database return. Pure.

const KINDS = { chat: "Chat messages", board: "Board posts", poll: "Poll votes", survey: "Survey answers", session: "Session check-ins" };
const name = (e) => `${e.name || "Untitled event"}${e.deleted ? " (deleted)" : ""}`;
const day = (value) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
export const periodText = (from, to) => (from === to ? day(from) : `${day(from)} to ${day(to)}`);
const versus = ({ delta }) => (delta ? ` (${delta})` : "");

// Each kind of report: [label, value] lines for the email, and rows for the file.
const BUILD = {
  Sales: (r) => ({
    lines: [
      ["Net sales", moneyList(r.money, "net") + versus(moneyChange(r.money, r.previous?.money, "net"))],
      ["Orders", count(r.orders) + versus(change(r.orders, r.previous?.orders))],
      ["Tickets sold", count(r.tickets) + versus(change(r.tickets, r.previous?.tickets))],
      ["Refunded", moneyList(r.money, "refunded")],
    ],
    top: (r.events || []).filter((e) => e.orders).slice(0, 5).map((e) => [name(e), `${moneyList([e], "net")} · ${count(e.tickets)} tickets`]),
    rows: (r.series || []).map((s) => ({ Day: s.day, Currency: s.currency.toUpperCase(), Orders: s.orders, Tickets: s.tickets, "Before refunds": s.gross, "Net sales": s.net })),
    empty: !r.allOrders,
  }),
  Financial: (r) => ({
    lines: (r.money.length ? r.money : [{ currency: "usd", gross: 0, refunded: 0, net: 0, tax_kept: 0 }]).flatMap((m) => {
      const tag = r.money.length > 1 ? ` (${m.currency.toUpperCase()})` : "";
      return [[`Before refunds${tag}`, moneyList([m], "gross")], [`Refunded${tag}`, moneyList([m], "refunded")], [`Net sales${tag}`, moneyList([m], "net")], [`Tax inside net sales${tag}`, moneyList([m], "tax_kept")]];
    }),
    top: [],
    rows: (r.events || []).map((e) => ({ Event: name(e), Date: e.date || "", Currency: e.currency.toUpperCase(), Orders: e.orders, "Before refunds": e.gross, Refunded: e.refunded, "Net sales": e.net })),
    empty: !r.allOrders,
  }),
  Attendance: (r) => ({
    lines: [["Expected", count(r.expected)], ["Checked in", count(r.arrived)], ["Show rate", percent(r.measured.came, r.measured.expected) || "No check-ins"], ["No-shows", count(r.noShows.people)]],
    top: [],
    rows: (r.events || []).map((e) => ({ Event: name(e), Date: e.date || "", Expected: e.expected, Came: e.came, "Came without booking": e.extra })),
    empty: !r.expected && !r.arrived,
  }),
  Engagement: (r) => ({
    lines: Object.entries(KINDS).map(([key, label]) => [label, count(r.totals[key]) + versus(change(r.totals[key] || 0, r.previous?.[key]))]),
    top: [],
    rows: (r.series || []).map((s) => ({ Day: s.day, Activity: KINDS[s.kind] || s.kind, Count: s.count })),
    empty: !Object.values(r.totals).some(Boolean),
  }),
};

const table = (rows) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0f0f0;margin:4px 0 18px">${rows
    .map(([label, value]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #f0f0f0;color:#6b7280;font-size:13px">${esc(label)}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #f0f0f0;color:#111827;font-size:14px;font-weight:600">${esc(value)}</td></tr>`)
    .join("")}</table>`;

// { subject, html(fileUrl), file, fileName } for one report over [from, to].
export function reportMessage({ title, type, from, to, report, projectName, eventName = "", sender = "", openUrl = "" }) {
  const kind = BUILD[type] ? type : "Sales";
  const { lines, top, rows, empty } = BUILD[kind](report);
  const when = periodText(from, to);
  const about = [projectName, eventName].filter(Boolean).join(", ");
  const attendance = kind === "Attendance" ? " Events held in this period are counted." : "";
  const test = Number(report.test?.orders) || 0;
  const file = csvText(rows);
  return {
    subject: `${title || `${kind} report`}: ${when}`,
    file,
    fileName: file ? `${kind.toLowerCase()}-${from}-to-${to}.csv` : "",
    html: (fileUrl) =>
      emailShell({
        eyebrow: about || "Geiger Events",
        heading: title || `${kind} report`,
        body:
          paragraph(esc(`${when}.${attendance}${empty ? " Nothing happened in this period." : ""}`)) +
          table(lines) +
          (top.length ? paragraph("<strong>By event</strong>") + table(top) : "") +
          (test ? paragraph(esc(`${count(test)} of these orders ${test === 1 ? "was" : "were"} paid with test cards. No real money moved.`)) : "") +
          (fileUrl ? paragraph(`<a href="${esc(fileUrl)}" style="color:#111827">Download the full table as a CSV file</a>. The link works for 30 days, for anyone who has it.`) : ""),
        cta: openUrl ? { url: openUrl, label: "Open Analytics" } : null,
        footer: `${sender ? `${sender} added you to this report` : "You were added to this report"} in Geiger Events.${sender ? " Reply to this email to be taken off it." : ""}`,
      }),
  };
}
