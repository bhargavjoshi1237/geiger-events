import { after, NextResponse } from "next/server";

import { sendSuiteEmail } from "@/lib/email/client";
import { normalizePackagesPage, sellablePackages } from "@/lib/events/packages";
import { getSaleEvent } from "@/lib/events/sale_event";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { emailShell, escapeHtml, paragraph } from "@/lib/sourcing/email";
import { UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const refuse = (error, status) => NextResponse.json({ error }, { status });
const text = (value, max) => String(value ?? "").trim().slice(0, max);

// Where enquiries go: the address on the packages page, else the event's support address, else the person who made the event.
async function recipientOf(event, page) {
  if (EMAIL.test(page.leadsRecipient)) return page.leadsRecipient;
  if (EMAIL.test(event.payments?.supportEmail || "")) return event.payments.supportEmail;
  if (!event.createdBy) return "";
  const { data } = await adminClient().auth.admin.getUserById(event.createdBy);
  return data?.user?.email || "";
}

async function tellOrganiser(event, to, row, id) {
  const lines = [
    ["Name", `${row.first_name} ${row.last_name}`.trim()],
    ["Email", row.email],
    ["Phone", row.phone],
    ["Package", row.package_name || "Any package"],
    ["How many", row.quantity],
    ["Message", row.message],
  ].filter(([, value]) => value);
  const res = await sendSuiteEmail({
    template: "events.package_enquiry",
    to,
    replyTo: row.email,
    subject: `Package enquiry for ${event.name}`,
    html: emailShell({
      eyebrow: "Geiger Events · Packages",
      heading: `New enquiry for ${event.name}`,
      body: lines.map(([label, value]) => paragraph(`<strong>${label}:</strong> ${escapeHtml(String(value)).replace(/\n/g, "<br>")}`)).join(""),
      footer: "Reply to this email to answer them. The enquiry is also saved in the event's Packages Page editor.",
    }),
    idempotencyKey: `package-enquiry:${id}`,
  });
  if (!res?.ok) console.error("[package-enquiry.email]", id, res?.error || "not sent");
}

// POST { eventId, packageId, firstName, lastName, email, phone, quantity, message }: a visitor asks about a package.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!UUID_RE.test(String(body?.eventId || ""))) return refuse("Invalid request.", 400);
  const email = text(body.email, 320);
  const firstName = text(body.firstName, 120);
  if (!firstName || !EMAIL.test(email)) return refuse("Enter your name and a valid email address.", 400);
  try {
    const sb = adminClient();
    if (!(await underLimit(sb, `package-enquiry:${callerKey(request)}`, 5, 600))) return refuse("That's a lot of enquiries. Please try again in 10 minutes.", 429);
    const event = await getSaleEvent(body.eventId);
    const page = normalizePackagesPage(event?.packagesPage);
    const packages = event && page.enabled ? sellablePackages(event) : [];
    if (!packages.some((p) => p.mode === "enquire") && !(page.enabled && page.leadsEnabled)) return refuse("This event isn't taking enquiries.", 404);

    const quantity = Math.floor(Number(body.quantity));
    const to = await recipientOf(event, page);
    const row = {
      project_id: event.projectId,
      event_id: event.id,
      package_id: null,
      package_name: "",
      first_name: firstName,
      last_name: text(body.lastName, 120),
      email,
      phone: text(body.phone, 60),
      quantity: quantity > 0 && quantity < 100_000 ? quantity : null,
      message: text(body.message, 4000),
      recipient: to,
    };
    const chosen = packages.find((p) => String(p.id) === String(body.packageId));
    if (chosen) Object.assign(row, { package_id: chosen.id, package_name: chosen.name });
    const { data, error } = await sb.from("package_enquiries").insert(row).select("id").single();
    if (error) throw new Error(error.message);
    if (to) after(() => tellOrganiser(event, to, row, data.id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[package-enquiry]", e);
    return refuse("That didn't send. Please try again in a moment.", 503);
  }
}
