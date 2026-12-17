# Design-partner go-to-market research (2026-12-14)

Offer being tested: **host one real event on Geiger Events free, tell us what worked and what didn't.** Market: US first, English Canada later. Prices are as of 2026-12-14 unless noted; "(3p)" = third-party figure, re-check before quoting.

## 1. Market facts to build the pitch on

- **Eventbrite is in turmoil.** Bending Spoons closed a ~$500M take-private in Mar 2026; CEO Julia Hartz left; large layoffs 13 Apr 2026; Flex retired and Pro closed to new subscribers ([heise](https://www.heise.de/en/news/Event-platform-Eventbrite-lays-off-a-large-part-of-its-employees-11257427.html), [Eventbrite help](https://www.eventbrite.ca/help/en-ca/articles/193833/eventbrites-new-pricing-plans/)). Bending Spoons also owns Meetup, whose organizer price roughly doubled after its takeover. Every competitor is already publishing about it, so it is a door-opener, not a differentiator.
- **FTC all-in pricing rule** (16 CFR 464) applies to live-event tickets since 12 May 2025: fees must be in the headline price. Eventbrite's fee now visibly inflates the organizer's price.
- **Ticketing-vendor collapses make buyers check you out:** Lyte (Sep 2024, festivals owed $330k / $288k), Tickets.ie (Jun 2026, ~€600k), Brown Paper Tickets ($9M WA AG settlement). Geiger's counter: with Stripe direct charges, ticket money settles in the organizer's own Stripe; Geiger never holds it.

## 2. Is "no per-ticket fee" differentiating? Only partly.

| Platform | Organizer pricing |
|---|---|
| Eventbrite US | 3.7% + $1.79 per paid ticket + 2.9% processing; pays after the event, can hold 20% |
| Luma | Free plan 5%; **Plus $59/mo annual (~$708/yr), 0% platform fee**, payouts to host's Stripe; no native seat maps |
| Ticket Tailor | £0.60/ticket PAYG, prepaid from £0.22; **seated tickets cost 2 credits** |
| Hi.Events | Cloud 1.25% + $0.60; reserved seating only with paid license |
| Tito | 3% capped at €25 per ticket |
| Humanitix US | conflicting on its own site: 2.1% + $0.99 vs 5% + $1.29 |
| Posh | ~10% + $0.99 (3p) |
| Zeffy | $0 for nonprofits |
| Showpass (CA) | 1% + $0.59 |
| Whova / Sessionize | ~$500–1,000+/event + 3% + $0.99 / ~$499 per commercial event (3p) |
| Bizzabo / Accelevents | ~$18k/yr floor / from $7.5k per event |
| Geiger | Plus $79/mo (~$790/yr), 0% platform fee, organizer's own Stripe |

500 tickets × $40, platform fees only: Ticket Tailor ~$400, Hi.Events $550, Tito $600, Luma Plus $708, **Geiger $790**, Luma free $1,000, Eventbrite ~$1,635, Posh ~$2,500.
Geiger breaks even vs Eventbrite at ~240 paid tickets/yr at $40; vs Ticket Tailor PAYG at ~1,000 GA tickets or ~500 seated. **The flat fee wins on high-volume / high-price / seated events.**

## 3. Recommended wedge

1. **Primary — independent seated events, 300–5,000 seats** (comedy, theatre, combat-sports cards in rented halls, school/church performances, galas). Per-ticket fees hurt most here; Luma has no seat maps, Hi.Events paywalls seating, Ticket Tailor doubles seated credits, Eventbrite reserved seating can't combine with recurring/waitlist. Avoid big arenas (exclusive Ticketmaster deals, on-sale traffic risk); the 18,600-seat/UFC seeds are demos, not first customers.
2. **Secondary — niche conferences, 150–2,000 attendees** that stitch Sessionize + Tito/Eventbrite + Whova + spreadsheets for booths. Only pitch once CFP, agenda and booths are real end to end.
3. **Not a lead pitch — community organizers leaving Eventbrite.** Crowded (Luma Plus, Ticket Tailor, Hi.Events, Humanitix own it with reviews and lower prices). Use for SEO/comparison pages.

Every comparable startup won one narrow community first (Ticket Tailor: London cabaret/club nights by cold call; Tito: dev conferences; Posh: NYU nightlife; DICE: London gigs; Zeffy: Quebec nonprofits). None launched as all-in-one.

## 4. Where to find leads (legitimately)

Rule: use platforms only to **discover** organizers by hand; take contact details from the organizer's **own** site (log URL + date as proof of publication for CASL). Never run scrapers on Eventbrite, Luma, Meetup, LinkedIn, BoxRec (all prohibit it; hiQ v. LinkedIn ended in a consent judgment).

| Source | Fit | Notes |
|---|---|---|
| Eventbrite browse `eventbrite.com/d/<state>--<city>/<category>/` → organizer profiles | Seated + recurring paid events | Past events show frequency; estimate fee bill for the first line of the email. API is gone, scraping banned. |
| Combat sports: state athletic commission schedules (CA CSAC agendas/events PDF; NV, TX, FL, NJ, ON), Tapology, promoter Facebook pages | Seated wedge | Public records; qualify that the venue has no exclusive ticketing deal. Phone/DM first. |
| PublicWWW footprint search (`eb_widgets.js`, `eventbrite.com/e/`, Ticket Tailor, `lu.ma/`) | Organizer domains paying per-ticket fees | Free: 1,000 results/search; Pro $109 for one month. Then Hunter domain → email. |
| confs.tech JSON (MIT, GitHub), Sessionize event pages, Papercall `?open-cfps=true`, CFP Land | Conferences 3–9 months out | Open CFP = in their tooling window. |
| CVB convention calendars (Visit Salt Lake, Choose Chicago, Visit Denver…) and TSNN/Expo Marketing | Associations, regional expos | Long sales cycle; later stage. |
| Reddit r/eventplanning, r/eventprofs, r/EventProduction; Slack: Event Professionals Network, Eventpreneurs; FB: Event Pros Gather | Trust + inbound | No self-promo; answer questions. |
| PCMA Convening Leaders (10–13 Jan 2027, Miami Beach), IMEX America (28–30 Sep 2027) | Later | Enterprise-skewed; walk the floor, don't buy a booth. |

Skip: student orgs, weddings, nonprofits (Zeffy is free), enterprise conferences, bought lists.

Budget stack (~$130–250/mo): Google Sheet CRM, Apollo free/Basic ($49), Hunter Starter ($49), Instantly Growth ($47), one month PublicWWW Pro ($109). Skip Clay/BuiltWith/Common Crawl for now.

**Lead score (0–100):** current platform Eventbrite/Partiful 25, Luma free/Universe 15, TT/Humanitix/Luma Plus 5 · paid tickets/yr 300–5,000 = 20, 5k–20k = 15 · recurring 15 · needs seating/booths/CFP/memberships/merch 5 each (max 20) · reachable owner 10 · trigger in last 90 days 10 · **next event 4–10 weeks out = must for the free one-event offer** · −20 exclusive venue contract or enterprise procurement.

## 5. Compliance

- **CAN-SPAM (US):** cold B2B email allowed; accurate sender, no deceptive subject, postal address, working opt-out honored within 10 business days.
- **CASL (Canada):** consent needed; cold email only defensible under *conspicuous publication* (address published by the person/org itself, no "no solicitation" notice, relevant to their role). Guessed/enriched addresses fail (CompuFinder, FCA 2020). Up to C$10M per violation. Phone calls are outside CASL.
- Separate sending domain with SPF/DKIM/DMARC; 30–50 emails per inbox per day.

## 6. What's missing from the pitch (build before outreach)

**Scope rule for every proposal:** Geiger is event management + ticketing, not promotion or marketing. Every proposal, one-pager and first message states plainly that it will not increase ticket sales or bring new buyers, and includes the "What Geiger does / doesn't do" block (canonical copy on the Outreach tab of the lead sheet). Only list features verified in code. Do not reuse `docs/product-pitch.md`; it still claims campaigns, SMS, WhatsApp and ads.

1. **Honest fee calculator + pricing page** — compare vs Eventbrite, Luma Plus, Ticket Tailor, Hi.Events, Posh, with dated sources and where Geiger is *not* cheaper.
2. **Trust pack** — status page; security page (Stripe-hosted card entry/PCI SAQ-A, encryption, 2FA, sub-processors, data export); "where the money goes" page (payouts to your Stripe, Stripe's first-payout delay of 7–14 days and possible reserves, **organizer handles chargebacks under direct charges**); ticketing terms + privacy (CCPA, PIPEDA) linked from checkout; WCAG statement.
3. **Design-partner terms** — free event, we build the event + seat map with you, founder's phone on event day (video/onsite for first door opening); in return a feedback call, a quote/case study, logo permission. Set a decision date and a post-beta offer (e.g. 50% off Plus for 12 months).
4. **Live demo event + 90-second video** — create event → seat map → buy → money lands in Stripe → scan at kiosk.
5. **Migration offer** — "send us your Eventbrite export and seat chart; we rebuild your next event in 48 hours."
6. **One-pager per segment** — one hook, the trust/payout explanation, the offer, founder photo and phone.
7. **Fix our own public pages** — Google was repeating "pre-alpha, don't run a paid event", "per-ticket fees extra", London HQ (see 2026-11-05-google-ai-exposure-analysis.md). Prospects will search us.
8. After 2–3 events: case study with real numbers, claim free G2/Capterra listings, ask partners for reviews.

## 7. Product blockers before a partner's real event (code audit on main de217f3)

| # | Blocker | Status |
|---|---|---|
| 1 | `events.buy_ticket` takes caller `p_price`, granted to anon; free path, door and kiosk call it from the browser → anyone can mint a confirmed paid ticket at $0 that check-in admits. Kiosk "Buy a ticket" records unpaid orders (`app/kiosk/[eventId]/page.js:204`). | OPEN |
| 2 | Anon-open RLS / RPCs: `ticket_question_answers`, `order_refunds`, `order_events`, `order_disputes`, inventory tables, campaigns, `workflow_runs`; `issue_order_refund` callable by anon (order UUID is in the QR → anyone can void a ticket); affiliate attribute/reverse RPCs; schema-wide `alter default privileges … to anon`. NFC tables fixed. | OPEN |
| 3 | Refunds are record-only (never call `pay.payments.refund`); paid session where `buy_ticket` then fails (sold out, expired hold) charges with no ticket and no refund; Stripe refunds/disputes not synced back. | OPEN |
| 4 | geiger-dash `PUBLIC_PREFIXES` lacks `/events/api/pay/webhook` → Connect webhook may be redirected to login; fulfilment then relies on the buyer returning. Needs a live end-to-end test with the tab closed. | RISK |
| 5 | Approval link `?approved=1&email=` unsigned; `/api/registrations/approval-email` has no auth and takes caller `origin`/`to` (phishing relay). | OPEN |
| 6 | Draft events public and buyable; made-up "General Admission" fallback ticket on events with no tiers. | OPEN |
| 7 | No free/RSVP confirmation email (success screen claims one), no refund/waitlist/reminder emails. | OPEN |
| 8 | Checkout has no ticketing terms/privacy link; no orders CSV; analytics CSVs are demo data. | PARTIAL |
| 9 | Canada: currency picker is USD/EUR/GBP only, no tax handling, no French checkout for Quebec. | OPEN (defer: US first) |
| 10 | Membership checkout still charges Geiger's own Stripe in USD. | OPEN (don't offer memberships to partners yet) |

Fixed since November: Stripe checkout reprices server-side (`lib/events/checkout_pricing.js`), discounts re-validated; direct charges with no application fee; Stripe Connect onboarding; paid ticket email with QR; check-in of paid orders; NFC RLS; attendee CSV is real data.

Plans in code: Early access $0, Basic $29, Plus $79, Pro $119 per month (geiger-dash `lib/pricing/plans.js`); Events app enforces no plan.

## 8. 30-day plan

- **Week 1–2: harden.** Blockers 1–7, then a full dress rehearsal: a real event on a real connected Stripe account, team buys paid + free tickets, closes the tab mid-checkout, refunds one, scans everything at the door.
- **In parallel:** lead sheet (100–150 scored seated-event leads in 6–8 US metros + conference CFP list), fee calculator, trust pack, one-pager, demo video, fix wrong facts on public pages.
- **Week 3–4: outreach.** 30–50 personalised touches/day (phone/DM first for promoters). Funnel target: 300–400 touches → 40–60 replies → 20–30 demos → 5–10 partners with events in Jan–Mar 2027.
