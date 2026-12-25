import assert from "node:assert/strict";
import test from "node:test";

import { budgetTarget, periodStart } from "./budgets.js";
import { checkGoogle, cleanCustomerId, explainAds, googleDay, readGoogle, setGoogleStatus } from "./google.js";
import { cleanAccountId, metaCampaign, metaDay, readMeta, setMetaStatus } from "./meta.js";

const answer = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("account ids are read however they are pasted", () => {
  assert.equal(cleanAccountId(" act_1234567 "), "1234567");
  assert.equal(cleanAccountId("abc"), "");
  assert.equal(cleanCustomerId("123-456-7890"), "1234567890");
  assert.equal(cleanCustomerId("123"), "");
});

test("Meta: status, purchases and pages", async () => {
  assert.equal(metaCampaign({ id: 1, status: "ACTIVE", effective_status: "WITH_ISSUES", objective: "OUTCOME_SALES" }).status, "active");
  assert.equal(metaDay({ campaign_id: 1, date_start: "2026-01-01", spend: "12.34", actions: [{ action_type: "purchase", value: "2" }, { action_type: "omni_purchase", value: "3" }] }).conversions, 3);
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push([url, init.headers.Authorization]);
    if (url.includes("/insights")) return answer({ data: [{ campaign_id: "1", date_start: "2026-01-01", spend: "1" }] });
    return url.includes("after=") ? answer({ data: [{ id: "2", status: "PAUSED" }] }) : answer({ data: [{ id: "1", status: "ACTIVE" }], paging: { next: "https://graph.facebook.com/v26.0/x?after=1" } });
  };
  const res = await readMeta({ token: "t", accountId: "9" }, { since: "2026-01-01", until: "2026-01-02", fetcher });
  assert.deepEqual([res.campaigns.map((c) => c.status), res.days.length, calls.length], [["active", "paused"], 1, 3]);
  assert.ok(calls.every(([url, auth]) => auth === "Bearer t" && !url.includes("access_token")));
  const bad = await setMetaStatus({ token: "t" }, "1", "paused", { fetcher: async () => answer({ error: { code: 190, message: "x" } }, 400) });
  assert.match(bad.error, /access token/);
});

test("Google: millionths, sign-in, and a pause that names one campaign", async () => {
  assert.deepEqual(googleDay({ campaign: { id: "7" }, segments: { date: "2026-01-01" }, metrics: { costMicros: "12345678", clicks: "4" } }), { external_id: "7", day: "2026-01-01", spend: 12.35, impressions: 0, clicks: 4, conversions: 0 });
  const sent = [];
  const fetcher = async (url, init) => {
    if (url.includes("oauth2")) return answer({ access_token: "a" });
    sent.push({ url, init });
    return answer({ results: [] });
  };
  const creds = { clientId: "c", clientSecret: "s", refreshToken: "r", customerId: "1234567890", managerId: "9999999999" };
  assert.equal((await readGoogle(creds, { since: "2026-01-01", until: "2026-01-02", fetcher })).ok, true);
  assert.equal(sent[0].init.headers["login-customer-id"], "9999999999");
  await setGoogleStatus(creds, "7", "paused", { fetcher });
  assert.deepEqual(JSON.parse(sent.at(-1).init.body).operations[0], { updateMask: "status", update: { resourceName: "customers/1234567890/campaigns/7", status: "PAUSED" } });
  assert.match((await checkGoogle(creds, { fetcher: async () => answer({ error: "invalid_grant" }, 400) })).error, /refresh token/);
  assert.match(explainAds([{ error: { details: [{ errors: [{ errorCode: { authorizationError: "DEVELOPER_TOKEN_NOT_APPROVED" } }] }] } }]), /test access/);
});

test("budget periods start where people expect", () => {
  const now = new Date("2026-07-15T10:00:00Z");
  assert.deepEqual(["Daily", "Weekly", "Monthly", "Lifetime"].map((p) => periodStart(p, now)), ["2026-07-15", "2026-07-13", "2026-07-01", null]);
  const totals = [{ platform: "meta_ads", external_id: "1", spend: "10" }, { platform: "meta_ads", external_id: "2", spend: "5" }, { platform: "google_ads", external_id: "1", spend: "99" }];
  assert.deepEqual([budgetTarget({ config: { platform: "meta_ads" } }, totals), budgetTarget({ config: { platform: "meta_ads", externalId: "2" } }, totals)], [15, 5]);
});
