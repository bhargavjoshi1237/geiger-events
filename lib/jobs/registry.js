// Every background job the app runs. One pg_cron schedule calls /api/internal/jobs each minute and lib/jobs/runner.js runs what is due.
// To add a job, add one line below. No new schedule, route or migration is needed.
//   key          stable name, stored in events.job_state; renaming it starts the job's clock again
//   everyMinutes the shortest gap between two runs; a late or missed run is caught up by the next call
//   budgetMs     optional, how long one run may take (default 40 s, the route stops at 60 s)
//   run(ctx)     ctx = { now: Date, budgetMs, request }. Return counts to log; return { ok: false, error } or throw when it failed.
// A run can happen twice or be cut off half way, so claim rows before acting and give outside calls an idempotency key.
export const JOBS = [
  { key: "webhooks.dispatch", everyMinutes: 1, run: (ctx) => import("./webhooks.js").then((m) => m.dispatchDueWebhooks(ctx)) },
  { key: "webhooks.housekeeping", everyMinutes: 24 * 60, run: () => import("./webhooks.js").then((m) => m.trimWebhooks()) },
  { key: "guest_emails.send", everyMinutes: 1, run: (ctx) => import("@/lib/guest_emails/runner").then((m) => m.runGuestEmails(ctx)) },
  { key: "guest_emails.plan", everyMinutes: 10, run: (ctx) => import("@/lib/guest_emails/plan").then((m) => m.planGuestEmails(ctx)) },
  { key: "notices.send", everyMinutes: 1, run: (ctx) => import("@/lib/notices/server").then((m) => m.runNotices(ctx)) },
  { key: "automations.run", everyMinutes: 1, run: (ctx) => import("./automations.js").then((m) => m.runAutomations(ctx)) },
  { key: "automations.plan", everyMinutes: 10, run: (ctx) => import("./automations.js").then((m) => m.planAutomations(ctx)) },
  { key: "automations.trim", everyMinutes: 24 * 60, run: () => import("./automations.js").then((m) => m.trimAutomations()) },
  { key: "campaigns.advance", everyMinutes: 1, run: (ctx) => import("./messaging.js").then((m) => m.runCampaigns(ctx)) },
  { key: "community.people", everyMinutes: 1, run: (ctx) => import("@/lib/community/server").then((m) => m.runCommunity(ctx)) },
  { key: "ads.sync", everyMinutes: 60, run: (ctx) => import("@/lib/advertising/sync").then((m) => m.syncAds(ctx)) },
  // Listed before messages.send, so a webinar confirmation usually leaves in the same minute.
  { key: "conference.webinar_mail", everyMinutes: 1, run: (ctx) => import("@/lib/live/webinar_mail").then((m) => m.runWebinarMail(ctx)) },
  { key: "messages.send", everyMinutes: 1, run: (ctx) => import("@/lib/messaging/sender").then((m) => m.runMessages(ctx)) },
  { key: "workspace.automations", everyMinutes: 1, run: (ctx) => import("./workspace.js").then((m) => m.runWorkspaceAutomations(ctx)) },
  { key: "workspace.maintenance", everyMinutes: 24 * 60, run: () => import("./workspace.js").then((m) => m.runWorkspaceMaintenance()) },
  { key: "orders.installments", everyMinutes: 5, run: (ctx) => import("@/lib/orders/plans").then((m) => m.chargeInstallments(ctx)) },
  { key: "orders.transfers", everyMinutes: 10, run: () => import("@/lib/orders/transfers").then((m) => m.closeTransfers()) },
  { key: "memberships.expire", everyMinutes: 60, run: () => import("@/lib/portal/memberships").then((m) => m.expireMemberships()) },
  // The database wakes /api/internal/waitlist/run as soon as a place is free; this catches anything that call missed.
  { key: "waitlist.offers", everyMinutes: 15, run: (ctx) => import("@/lib/waitlist/serve").then((m) => m.runDue(ctx)) },
  { key: "reports.send", everyMinutes: 5, run: (ctx) => import("@/lib/analytics/send_reports").then((m) => m.runScheduledReports(ctx)) },
  { key: "visits.trim", everyMinutes: 24 * 60, run: () => import("@/lib/visits/trim").then((m) => m.trimVisits()) },
  { key: "events.recurring", everyMinutes: 60, run: (ctx) => import("@/lib/events/recurring_job").then((m) => m.runRecurringEvents(ctx)) },
  { key: "agenda.mail", everyMinutes: 1, run: (ctx) => import("@/lib/agenda/job").then((m) => m.runAgenda(ctx)) },
  { key: "agenda.assign", everyMinutes: 5, run: (ctx) => import("@/lib/agenda/job").then((m) => m.runAssignments(ctx)) },
  { key: "conference.certificates", everyMinutes: 5, run: (ctx) => import("@/lib/conference/certificate_server").then((m) => m.runCertificates(ctx)) },
  { key: "conference.captions", everyMinutes: 1, run: (ctx) => import("@/lib/live/captions_server").then((m) => m.checkCaptions(ctx)) },
  { key: "conference.files", everyMinutes: 24 * 60, run: (ctx) => import("@/lib/conference/files").then((m) => m.trimUploads(ctx)) },
  { key: "conference.enquiries", everyMinutes: 5, run: (ctx) => import("@/lib/conference/enquiry_server").then((m) => m.runSponsorEnquiries(ctx)) },
  { key: "conference.sponsorships", everyMinutes: 10, run: (ctx) => import("@/lib/conference/sponsorship_server").then((m) => m.finishSponsorships(ctx)) },
  { key: "conference.room_sales", everyMinutes: 10, run: (ctx) => import("@/lib/live/room_sales_server").then((m) => m.finishRoomPurchases(ctx)) },
  { key: "conference.erased_files", everyMinutes: 5, run: () => import("@/lib/conference/files").then((m) => m.removeErasedFiles()) },
  { key: "affiliates.tiers", everyMinutes: 60, run: () => import("@/lib/conference/affiliate_server").then((m) => m.runAffiliateTiers()) },
];
