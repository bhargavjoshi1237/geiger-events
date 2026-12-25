import { ACCOUNT_STATUS, CONNECT_COUNTRIES } from "@geiger/pay";
import { PayError } from "@geiger/pay/server";

import { canManagePay, withPayProject } from "@/lib/pay/project_access";
import { getDemoMode, pay, saveDemoMode } from "@/lib/pay/server";
import { isDemoConfigured } from "@/lib/stripe/server";

// Stripe reviews accounts after onboarding; re-check an unfinished one at most once a minute.
const RESYNC_AFTER_MS = 60_000;

function isStale(account) {
  if (account.status !== ACCOUNT_STATUS.ACTION_REQUIRED && account.status !== ACCOUNT_STATUS.PENDING) return false;
  return !account.syncedAt || Date.now() - new Date(account.syncedAt).getTime() > RESYNC_AFTER_MS;
}

const withProject = (projectId, work, options) => withPayProject(projectId, "pay/account", work, options);
const WRITE = { write: true };

function requireStripe() {
  if (!pay.configured) {
    throw new PayError("stripe_unconfigured", "Stripe isn't set up for Geiger Events yet.", { status: 503 });
  }
}

async function readJson(request) {
  return request.json().catch(() => ({}));
}

// The Stripe return and refresh links come back to the screen that started onboarding, on this site only.
function returnUrlFrom(request, value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    throw new PayError("invalid_request", "Missing the page to return to after Stripe.");
  }
  if (url.origin !== request.headers.get("origin")) {
    throw new PayError("invalid_request", "Stripe can only return you to this site.");
  }
  url.hash = "";
  url.searchParams.delete("stripe");
  return (step) => {
    const next = new URL(url);
    next.searchParams.set("stripe", step);
    return next.toString();
  };
}

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const projectId = params.get("projectId");
  return withProject(projectId, async ({ session, organizationId }) => {
    let account = pay.configured ? await pay.accounts.summary(organizationId) : { status: ACCOUNT_STATUS.NOT_CONNECTED };
    if (account.id && (params.get("refresh") === "1" || isStale(account))) {
      account = await pay.accounts.refresh(organizationId).catch((error) => {
        console.error("[pay/account] refresh", error);
        return account;
      });
    }
    return {
      account,
      canManage: await canManagePay(session, organizationId, projectId),
      stripeConfigured: pay.configured,
      demoMode: await getDemoMode(projectId),
      demoAvailable: isDemoConfigured(),
    };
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
    const returnTo = returnUrlFrom(request, body.returnUrl);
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

// Demo mode decides whether ticket sales take real money, so like connecting Stripe it's owner-only.
export async function PUT(request) {
  const body = await readJson(request);
  return withProject(body.projectId, async ({ session, user, organizationId }) => {
    if (typeof body.demoMode !== "boolean") throw new PayError("invalid_request", "`demoMode` must be true or false.");
    if (!(await canManagePay(session, organizationId, body.projectId))) {
      throw new PayError("forbidden", "Only organization owners can change demo mode.", { status: 403 });
    }
    if (body.demoMode && !isDemoConfigured()) {
      throw new PayError("demo_unavailable", "Geiger's demo sandbox isn't configured.", { status: 503 });
    }
    return { demoMode: await saveDemoMode(body.projectId, body.demoMode, user.id) };
  }, WRITE);
}
