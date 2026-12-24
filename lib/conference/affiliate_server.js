import { createHmac } from "node:crypto";

import { pageSecret } from "@/lib/events/page_access/cookie";
import { eventWhen } from "@/lib/guest_emails/copy";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { fmtSlot } from "@/lib/meetings/time";
import { callerKey } from "@/lib/messaging/public";
import { moneyText } from "@/lib/orders/money";
import { adminClient } from "@/lib/supabase/admin";

import { balanceOf, programPhase, ticketRates } from "./affiliate_money.js";
import { rows } from "./db.js";
import { ensureLink, linkPath, markSent } from "./links.js";
import { factTable, organizerName, p, sendConferenceEmail } from "./mail.js";

const lower = (v) => String(v || "").trim().toLowerCase();

export async function affiliateById(sb, id) {
  const { data, error } = await sb.from("affiliates").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`affiliates: ${error.message}`);
  return data || null;
}

const RATES = { percent: (v) => `${v}% of ticket sales`, flat_per_ticket: (v, c) => `${moneyText(v, c)} per ticket`, flat_per_order: (v, c) => `${moneyText(v, c)} per order` };
const codeOf = (event) => lower(event?.metadata?.payments?.currency) || "usd";
const saleOf = (c) => ({ id: c.id, at: c.created_at, event: c.program?.event?.name || "Event", tickets: Number(c.order?.quantity) || 1, amount: Number(c.amount), currency: c.currency, state: c.state, takenBack: Number(c.owed_back) || 0 });

// Everything on an affiliate's own page. Buyers are never named: an affiliate sees that a sale happened, not who bought.
export async function affiliatePage(sb, link, request) {
  const affiliate = await affiliateById(sb, link.subject_id);
  if (!affiliate) return null;
  const [balances, figures, enrolments, sales, payouts, organizer] = await Promise.all([
    rows(sb.rpc("affiliate_balances", { p_project: affiliate.project_id, p_affiliate: affiliate.id }), "balances"),
    rows(sb.rpc("affiliate_link_figures", { p_project: affiliate.project_id, p_affiliate: affiliate.id }), "figures"),
    rows(sb.from("affiliate_enrolments").select("id,ref_slug,code,status,rate_model,rate_value,tier:affiliate_tiers(name,rate_model,rate_value,ticket_type_rates,deleted_at),program:affiliate_programs(status,starts_at,ends_at,stop_at_event_start,attribution_window_days,rules,deleted_at,event:events(id,name,status,event_date,event_time,timezone,metadata,deleted_at))").eq("affiliate_id", affiliate.id).is("deleted_at", null).limit(200), "links"),
    rows(sb.from("affiliate_commissions").select("id,created_at,amount,currency,state,owed_back,order:event_orders(quantity),program:affiliate_programs(event:events(name))").eq("affiliate_id", affiliate.id).order("created_at", { ascending: false }).limit(100), "sales"),
    rows(sb.from("affiliate_payouts").select("id,amount,currency,method,reference,state,sent_at").eq("affiliate_id", affiliate.id).eq("state", "sent").is("deleted_at", null).order("sent_at", { ascending: false }).limit(100), "payouts"),
    organizerName(sb, affiliate.project_id),
  ]);
  const base = guestBaseUrl(request);
  const today = new Date().toISOString().slice(0, 10);
  const links = enrolments.filter((e) => e.program && !e.program.deleted_at && e.program.event && !e.program.event.deleted_at).map((e) => {
    const { event, ...program } = e.program;
    const mine = figures.filter((f) => f.enrolment_id === e.id);
    const tier = e.tier && !e.tier.deleted_at ? e.tier : null;
    const model = e.rate_model || tier?.rate_model;
    const past = program.stop_at_event_start && event.event_date && String(event.event_date).slice(0, 10) <= today;
    const phase = programPhase({ startsAt: program.starts_at, endsAt: program.ends_at });
    const on = affiliate.status !== "suspended" && e.status === "active" && program.status === "active" && (event.status || "Draft") !== "Draft" && !past;
    const live = on && !phase;
    const at = (iso) => fmtSlot(iso, undefined, event.timezone);
    return {
      soon: on && phase === "waiting" ? at(program.starts_at) : "", until: live && program.ends_at ? at(program.ends_at) : "",
      rates: RATES[model] ? ticketRates(event.metadata?.tickets, tier?.ticket_type_rates, program.rules?.excludedTicketTypes).map((t) => ({ ticket: t.name, rate: t.rate === null ? "" : RATES[model](t.rate, codeOf(event)) })) : [],
      id: e.id, event: event.name || "Event", when: eventWhen(event), date: event.event_date || "", url: `${base}/e/${event.id}?ref=${encodeURIComponent(e.ref_slug)}`, code: e.code || "", live,
      rate: RATES[model]?.(Number(e.rate_value ?? tier?.rate_value) || 0, codeOf(event)) || "", tier: tier?.name || "", days: Number(program.attribution_window_days) || 30,
      clicks: Number(mine[0]?.clicks) || 0, orders: mine.reduce((sum, f) => sum + (Number(f.orders) || 0), 0),
      earned: mine.filter((f) => f.currency).map((f) => ({ currency: f.currency, amount: Number(f.earned) || 0 })),
    };
  }).sort((a, b) => Number(b.live) - Number(a.live) || String(b.date).localeCompare(String(a.date)));
  return {
    organizer,
    view: {
      name: affiliate.name, status: affiliate.status, payTo: affiliate.payout_details?.text || "", links, balances: balances.map(balanceOf), sales: sales.map(saleOf),
      payouts: payouts.map((x) => ({ id: x.id, amount: Number(x.amount), currency: x.currency, method: x.method, reference: x.reference, at: x.sent_at })),
    },
  };
}

// What an affiliate may change about themselves: accept the invitation, and say how they want to be paid.
export async function saveAffiliate(sb, affiliate, body) {
  const patch = {};
  if (body.accept === true && affiliate.status === "invited") Object.assign(patch, { status: "active", accepted_at: new Date().toISOString() });
  if (typeof body.payTo === "string") patch.payout_details = { ...(affiliate.payout_details || {}), text: body.payTo.replace(/\r\n?/g, "\n").trim().slice(0, 500) };
  if (Object.keys(patch).length) await rows(sb.from("affiliates").update(patch).eq("id", affiliate.id).eq("status", affiliate.status).select("id"), "affiliate");
  return patch;
}

const refused = (result) => (result.skipped ? { error: "This email is switched off under Settings, Notifications. Copy the link and send it yourself." } : result.ok ? null : { error: "The email couldn't be sent. Copy the link and send it yourself, or try again." });

export async function emailAffiliate(sb, affiliate, { userId, request } = {}) {
  const email = lower(affiliate.email);
  if (!email) return { error: "Add the affiliate's email address first." };
  if (affiliate.status === "suspended") return { error: "This affiliate is paused. Reactivate them first." };
  const link = await ensureLink(sb, { projectId: affiliate.project_id, kind: "affiliate", subjectId: affiliate.id, email, userId, lasting: true });
  const organizer = await organizerName(sb, affiliate.project_id);
  const bad = refused(await sendConferenceEmail({
    projectId: affiliate.project_id, notification: "affiliate_approved", to: email, organizer,
    mail: {
      subject: affiliate.status === "invited" ? `${organizer} invited you to be an affiliate` : `Your affiliate page for ${organizer}`, name: affiliate.name,
      body: p(`${organizer} pays you a commission on tickets people buy through your link.`) + p("Your page has your links, the visits and orders they brought, and what you've earned and been paid."),
      cta: { url: `${guestBaseUrl(request)}${linkPath(link)}`, label: "Open your page" }, footer: "This link is personal: anyone who has it can see your earnings.",
    },
  }));
  if (bad) return bad;
  await markSent(sb, link);
  await rows(sb.from("affiliates").update({ invited_at: new Date().toISOString() }).eq("id", affiliate.id).eq("status", "invited").select("id"), "invited");
  return { sent: true };
}

// Tells the affiliate about a payout the organizer has just marked as sent.
export async function emailPayout(sb, payoutId, request) {
  const [payout] = await rows(sb.from("affiliate_payouts").select("*").eq("id", payoutId).eq("state", "sent"), "payout");
  const affiliate = payout && (await affiliateById(sb, payout.affiliate_id));
  if (!affiliate?.email) return { error: "This affiliate has no email address." };
  const link = await ensureLink(sb, { projectId: affiliate.project_id, kind: "affiliate", subjectId: affiliate.id, email: lower(affiliate.email), lasting: true });
  const organizer = await organizerName(sb, affiliate.project_id);
  const amount = moneyText(payout.amount, payout.currency);
  return refused(await sendConferenceEmail({
    projectId: affiliate.project_id, notification: "affiliate_payout", to: lower(affiliate.email), organizer, key: `affiliate-payout:${payout.id}:${payout.sent_at}`,
    mail: {
      subject: `${organizer} sent you ${amount}`, name: affiliate.name,
      body: p(`${organizer} has recorded a payment of ${amount} for your affiliate commission. They send the money themselves, so ask them if it doesn't arrive.`) + factTable([["Amount", amount], ["How", payout.method === "manual" ? "" : payout.method], ["Reference", payout.reference]]),
      cta: { url: `${guestBaseUrl(request)}${linkPath(link)}`, label: "See your earnings" },
    },
  })) || { sent: true };
}

// The same visitor on the same browser, without keeping their address.
export const visitorKey = (request) => createHmac("sha256", pageSecret()).update(`affiliate-visit|${callerKey(request)}|${request.headers.get("user-agent") || ""}`).digest("hex");

export async function runAffiliateTiers() {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const { data, error } = await sb.rpc("refresh_affiliate_tiers", {});
  if (error) throw new Error(`tiers: ${error.message}`);
  return { moved: Number(data) || 0 };
}
