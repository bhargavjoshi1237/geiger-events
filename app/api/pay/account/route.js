import { ACCOUNT_STATUS, CONNECT_COUNTRIES } from "@geiger/pay";
import { PayError } from "@geiger/pay/server";

import { canManage, ownPage, readJson, requireOwner, requireStripe, withProject } from "@/lib/pay/access";
import { gatewaySummaries, isStale, requireGateway } from "@/lib/pay/gateways";
import { pay, projectPayments, saveProjectPayments } from "@/lib/pay/server";
import { isDemoConfigured } from "@/lib/stripe/server";

const WRITE = { write: true };

async function stripeAccount(organizationId, refresh) {
  if (!pay.configured) return { status: ACCOUNT_STATUS.NOT_CONNECTED };
  const account = await pay.accounts.summary(organizationId);
  if (!account.id || !(refresh || isStale(account))) return account;
  return pay.accounts.refresh(organizationId).catch((error) => {
    console.error("[pay/account] refresh", error);
    return account;
  });
}

// Every account the organization can take money with, and how this project uses them.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const projectId = params.get("projectId");
  const refresh = params.get("refresh") === "1";
  return withProject(projectId, async ({ session, organizationId }) => {
    const [account, gateways, payments, manage] = await Promise.all([
      stripeAccount(organizationId, refresh),
      gatewaySummaries(organizationId, { refresh }),
      projectPayments(projectId),
      canManage(session, organizationId, projectId),
    ]);
    return { account, gateways, ...payments, canManage: manage, stripeConfigured: pay.configured, demoAvailable: isDemoConfigured() };
  });
}

export async function POST(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ session, organizationId }) => {
    requireStripe();
    const country = String(body.country || "").toUpperCase();
    if (!CONNECT_COUNTRIES.some((item) => item.code === country)) {
      throw new PayError("invalid_request", "Choose the country your business is based in.");
    }
    const page = ownPage(request, body.returnUrl);
    const returnTo = (step) => {
      const url = new URL(page);
      url.searchParams.set("stripe", step);
      return url.toString();
    };
    const { data: org } = await session
      .from("organizations")
      .select("name")
      .eq("id", organizationId)
      .maybeSingle();
    const { url } = await pay.accounts.startOnboarding({
      session,
      organizationId,
      country,
      displayName: org?.name || undefined,
      returnUrl: returnTo("return"),
      refreshUrl: returnTo("refresh"),
    });
    return { url };
  }, WRITE);
}

export async function PATCH(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ organizationId }) => {
    requireStripe();
    return { account: await pay.accounts.refresh(organizationId) };
  }, WRITE);
}

export async function DELETE(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ session, organizationId }) => {
    requireStripe();
    return { account: await pay.accounts.disconnect({ session, organizationId }) };
  }, WRITE);
}

const SWITCHES = {
  demoMode: (value) => typeof value === "boolean",
  cardProvider: (value) => value === "stripe" || value === "square",
  paypal: (value) => typeof value === "boolean",
};

// Changes any of demoMode, cardProvider and paypal. They decide where a project's ticket money goes, so they're owner-only.
export async function PUT(request) {
  const { projectId, ...body } = await readJson(request);
  return withProject(projectId, async ({ session, user, organizationId }) => {
    const changes = Object.entries(body).filter(([name]) => Object.hasOwn(SWITCHES, name));
    if (!changes.length || changes.some(([name, value]) => !SWITCHES[name](value))) throw new PayError("invalid_request", "There is nothing to change.");
    await requireOwner(session, organizationId, projectId, "Only organization owners can change how this project takes payments.");
    if (body.demoMode && !isDemoConfigured()) {
      throw new PayError("demo_unavailable", "Geiger's demo sandbox isn't configured.", { status: 503 });
    }
    if (body.cardProvider === "square") requireGateway("square");
    if (body.paypal) requireGateway("paypal");
    return saveProjectPayments(projectId, Object.fromEntries(changes), user.id);
  }, WRITE);
}
